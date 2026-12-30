#include <dlfcn.h>
#include <pthread.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

enum { LOAD, RUN, REPLY, REQUEST, DONE, FAILED };
enum { CUSTOM_DERIVE, ATTRIBUTE, BANG };

struct buffer {
  uint8_t *data;
  size_t length;
  size_t capacity;
  struct buffer (*reserve)(struct buffer, size_t);
  void (*drop)(struct buffer);
};

struct bridge {
  struct buffer input;
  struct buffer (*dispatch)(void *, struct buffer);
  void *environment;
  bool force_show_panics;
};

struct string { const char *data; size_t length; };
struct strings { const struct string *data; size_t length; };
struct client { const void *handle_counters; struct buffer (*run)(struct bridge); };

struct proc_macro {
  uint32_t kind;
  union {
    struct { struct string name; struct strings attributes; struct client client; } derive;
    struct { struct string name; struct client client; } other;
  };
};

struct proc_macros { const struct proc_macro *data; size_t length; };

struct message { uint8_t kind; uint32_t length; uint8_t *data; };

static int input, output;
static struct client *clients;
static uint32_t client_count;

static struct buffer reserve(struct buffer buffer, size_t additional) {
  size_t needed = buffer.length + additional;
  if (needed > buffer.capacity) {
    buffer.capacity = needed > 2 * buffer.capacity ? needed : 2 * buffer.capacity;
    buffer.data = realloc(buffer.data, buffer.capacity);
    if (!buffer.data) abort();
  }
  return buffer;
}

static void drop(struct buffer buffer) {
  free(buffer.data);
}

static struct buffer empty(void) {
  return (struct buffer){ .reserve = reserve, .drop = drop };
}

static void append(struct buffer *buffer, const void *data, size_t length) {
  *buffer = reserve(*buffer, length);
  memcpy(buffer->data + buffer->length, data, length);
  buffer->length += length;
}

static void append_number(struct buffer *buffer, uint32_t number) {
  append(buffer, &number, sizeof number);
}

static void append_string(struct buffer *buffer, struct string string) {
  append_number(buffer, string.length);
  append(buffer, string.data, string.length);
}

static void read_all(void *data, size_t length) {
  for (size_t done = 0; done < length;) {
    ssize_t count = read(input, (char *)data + done, length - done);
    if (count <= 0) exit(0);
    done += count;
  }
}

static struct message receive(void) {
  struct message message;
  read_all(&message.length, sizeof message.length);
  read_all(&message.kind, sizeof message.kind);
  message.data = malloc(message.length + 1);
  if (!message.data) abort();
  read_all(message.data, message.length);
  return message;
}

static void send(uint8_t kind, const void *data, uint32_t length) {
  struct buffer frame = empty();
  append_number(&frame, length);
  append(&frame, &kind, sizeof kind);
  append(&frame, data, length);
  for (size_t done = 0; done < frame.length;) {
    ssize_t count = write(output, frame.data + done, frame.length - done);
    if (count <= 0) exit(1);
    done += count;
  }
  drop(frame);
}

static void run(struct message message);

static void *run_nested(void *message) {
  run(*(struct message *)message);
  return NULL;
}

static struct buffer dispatch(void *environment, struct buffer request) {
  send(REQUEST, request.data, request.length);
  request.length = 0;
  for (;;) {
    struct message message = receive();
    if (message.kind == REPLY) {
      if (message.length > request.capacity) request = request.reserve(request, message.length);
      memcpy(request.data, message.data, message.length);
      request.length = message.length;
      free(message.data);
      return request;
    }
    pthread_t thread;
    if (pthread_create(&thread, NULL, run_nested, &message)) abort();
    pthread_join(thread, NULL);
  }
}

static void run(struct message message) {
  uint32_t client;
  memcpy(&client, message.data, sizeof client);
  struct bridge bridge = { .input = empty(), .dispatch = dispatch, .force_show_panics = message.data[sizeof client] };
  size_t header = sizeof client + 1;
  append(&bridge.input, message.data + header, message.length - header);
  free(message.data);
  struct buffer result = clients[client].run(bridge);
  send(DONE, result.data, result.length);
  result.drop(result);
}

static void load(struct message message) {
  const char *path = (const char *)message.data, *symbol = path + strlen(path) + 1;
  void *library = dlopen(path, RTLD_LAZY | RTLD_LOCAL);
  const struct proc_macros *macros = library ? dlsym(library, symbol) : NULL;
  free(message.data);
  if (!macros) {
    const char *error = dlerror();
    send(FAILED, error, strlen(error));
    return;
  }
  clients = realloc(clients, (client_count + macros->length) * sizeof *clients);
  struct buffer listing = empty();
  append_number(&listing, macros->length);
  for (size_t i = 0; i < macros->length; i++) {
    const struct proc_macro *macro = &macros->data[i];
    bool derive = macro->kind == CUSTOM_DERIVE;
    append_number(&listing, client_count);
    append_number(&listing, macro->kind);
    append_string(&listing, derive ? macro->derive.name : macro->other.name);
    if (derive) {
      append_number(&listing, macro->derive.attributes.length);
      for (size_t j = 0; j < macro->derive.attributes.length; j++) append_string(&listing, macro->derive.attributes.data[j]);
    }
    clients[client_count++] = derive ? macro->derive.client : macro->other.client;
  }
  send(DONE, listing.data, listing.length);
  drop(listing);
}

int main(void) {
  input = dup(STDIN_FILENO);
  output = dup(STDOUT_FILENO);
  if (input < 0 || output < 0 || !freopen("/dev/null", "r", stdin) || dup2(STDERR_FILENO, STDOUT_FILENO) < 0) return 1;
  for (;;) {
    struct message message = receive();
    if (message.kind == LOAD) load(message);
    else run(message);
  }
}
