#include <errno.h>
#include <ifaddrs.h>
#include <net/if.h>
#include <netinet/in.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

enum { FAMILY_NETLINK = 16, FAMILY_PACKET = 17 };
enum { MESSAGE_ERROR = 2, MESSAGE_DONE = 3, NEW_LINK = 16, GET_LINK = 18, NEW_ADDRESS = 20, GET_ADDRESS = 22 };
enum { REQUEST = 1, DUMP = 0x300 };
enum { LINK_ADDRESS = 1, LINK_BROADCAST = 2, LINK_NAME = 3 };
enum { ADDRESS = 1, LOCAL_ADDRESS = 2, BROADCAST_ADDRESS = 4 };

struct message { uint32_t length; uint16_t type, flags; uint32_t sequence, port; };
struct link { uint8_t family, padding; uint16_t type; int32_t index; uint32_t flags, change; };
struct address { uint8_t family, prefix, flags, scope; uint32_t index; };
struct attribute { uint16_t length, type; };
struct link_address { uint16_t family, protocol; int32_t index; uint16_t type; uint8_t packet, length, bytes[24]; };

union any_address {
  struct sockaddr any;
  struct sockaddr_in v4;
  struct sockaddr_in6 v6;
  struct link_address link;
};

struct interface {
  struct ifaddrs public;
  unsigned index;
  char name[IFNAMSIZ];
  union any_address address, mask, other;
};

#define ALIGNED(length) (((length) + 3) & ~3u)

struct listing {
  struct ifaddrs *first, **last;
};

static struct sockaddr *write_address(union any_address *address, int family, const void *bytes, uint32_t scope) {
  address->any.sa_family = family;
  if (family == AF_INET) memcpy(&address->v4.sin_addr, bytes, sizeof address->v4.sin_addr);
  else {
    memcpy(&address->v6.sin6_addr, bytes, sizeof address->v6.sin6_addr);
    if (IN6_IS_ADDR_LINKLOCAL(&address->v6.sin6_addr)) address->v6.sin6_scope_id = scope;
  }
  return &address->any;
}

static struct sockaddr *write_link_address(union any_address *address, const struct link *link, const void *bytes, size_t length) {
  address->link = (struct link_address){ .family = FAMILY_PACKET, .index = link->index, .type = link->type, .length = length };
  if (length <= sizeof address->link.bytes) memcpy(address->link.bytes, bytes, length);
  return &address->any;
}

static struct sockaddr *write_mask(union any_address *mask, int family, unsigned prefix) {
  uint8_t bytes[16] = {0};
  for (unsigned i = 0; i < prefix; i++) bytes[i / 8] |= 0x80 >> i % 8;
  return write_address(mask, family, bytes, 0);
}

static void read_link(struct interface *interface, const struct link *link, int type, const void *value, size_t length) {
  if (type == LINK_NAME) memcpy(interface->name, value, length < IFNAMSIZ ? length : IFNAMSIZ - 1);
  else if (type == LINK_ADDRESS) interface->public.ifa_addr = write_link_address(&interface->address, link, value, length);
  else if (type == LINK_BROADCAST) interface->public.ifa_broadaddr = write_link_address(&interface->other, link, value, length);
}

static void read_address(struct interface *interface, const struct address *address, int type, const void *value, size_t length) {
  if (type == ADDRESS && interface->public.ifa_addr) interface->public.ifa_dstaddr = write_address(&interface->other, address->family, value, address->index);
  else if (type == ADDRESS) interface->public.ifa_addr = write_address(&interface->address, address->family, value, address->index);
  else if (type == BROADCAST_ADDRESS) interface->public.ifa_broadaddr = write_address(&interface->other, address->family, value, address->index);
  else if (type == LOCAL_ADDRESS) {
    if (interface->public.ifa_addr) {
      interface->other = interface->address;
      interface->public.ifa_dstaddr = &interface->other.any;
    }
    interface->public.ifa_addr = write_address(&interface->address, address->family, value, address->index);
  }
}

static bool add_interface(struct listing *listing, const struct message *message) {
  bool is_link = message->type == NEW_LINK;
  const struct link *link = (const void *)(message + 1);
  const struct address *address = (const void *)(message + 1);
  if (!is_link && address->family != AF_INET && address->family != AF_INET6) return true;
  struct interface *interface = calloc(1, sizeof *interface);
  if (!interface) return false;
  interface->public.ifa_name = interface->name;
  interface->index = is_link ? link->index : address->index;
  if (is_link) interface->public.ifa_flags = link->flags;
  const char *at = (const char *)(message + 1) + (is_link ? sizeof *link : sizeof *address), *end = (const char *)message + message->length;
  while (at + sizeof(struct attribute) <= end) {
    const struct attribute *attribute = (const void *)at;
    size_t length = attribute->length - sizeof *attribute;
    if (attribute->length < sizeof *attribute) break;
    if (is_link) read_link(interface, link, attribute->type, attribute + 1, length);
    else read_address(interface, address, attribute->type, attribute + 1, length);
    at += ALIGNED(attribute->length);
  }
  if (!is_link) {
    interface->public.ifa_netmask = write_mask(&interface->mask, address->family, address->prefix);
    for (struct ifaddrs *each = listing->first; each; each = each->ifa_next) {
      const struct interface *known = (const struct interface *)each;
      if (known->index != interface->index) continue;
      memcpy(interface->name, known->name, IFNAMSIZ);
      interface->public.ifa_flags = known->public.ifa_flags;
      break;
    }
  }
  *listing->last = &interface->public;
  listing->last = &interface->public.ifa_next;
  return true;
}

static int list(int netlink, struct listing *listing, int type) {
  struct { struct message header; struct link body; } request = { { sizeof request, type, REQUEST | DUMP, type } };
  if (send(netlink, &request, sizeof request, 0) < 0) return -1;
  for (;;) {
    _Alignas(struct message) char buffer[8192];
    ssize_t length = recv(netlink, buffer, sizeof buffer, 0);
    if (length <= 0) return -1;
    for (const char *at = buffer; at + sizeof(struct message) <= buffer + length;) {
      const struct message *message = (const void *)at;
      if (message->type == MESSAGE_DONE) return 0;
      if (message->type == MESSAGE_ERROR) {
        errno = -*(const int *)(message + 1);
        return -1;
      }
      if (!add_interface(listing, message)) return -1;
      at += ALIGNED(message->length);
    }
  }
}

int getifaddrs(struct ifaddrs **interfaces) {
  struct listing listing = { .last = &listing.first };
  int netlink = socket(FAMILY_NETLINK, SOCK_RAW | SOCK_CLOEXEC, 0);
  if (netlink < 0) return -1;
  bool failed = list(netlink, &listing, GET_LINK) || list(netlink, &listing, GET_ADDRESS);
  int error = errno;
  close(netlink);
  if (failed) {
    freeifaddrs(listing.first);
    errno = error;
    return -1;
  }
  *interfaces = listing.first;
  return 0;
}

void freeifaddrs(struct ifaddrs *interfaces) {
  for (struct ifaddrs *next; interfaces; interfaces = next) {
    next = interfaces->ifa_next;
    free(interfaces);
  }
}

unsigned if_nametoindex(const char *name) {
  struct ifaddrs *interfaces;
  if (getifaddrs(&interfaces)) return 0;
  unsigned index = 0;
  for (struct ifaddrs *each = interfaces; each && !index; each = each->ifa_next) if (!strcmp(each->ifa_name, name)) index = ((struct interface *)each)->index;
  freeifaddrs(interfaces);
  if (!index) errno = ENODEV;
  return index;
}

char *if_indextoname(unsigned index, char *name) {
  struct ifaddrs *interfaces;
  if (getifaddrs(&interfaces)) return NULL;
  char *found = NULL;
  for (struct ifaddrs *each = interfaces; each && !found; each = each->ifa_next) if (((struct interface *)each)->index == index) found = strcpy(name, each->ifa_name);
  freeifaddrs(interfaces);
  if (!found) errno = ENXIO;
  return found;
}

struct if_nameindex *if_nameindex(void) {
  struct ifaddrs *interfaces;
  if (getifaddrs(&interfaces)) return NULL;
  size_t count = 0;
  for (struct ifaddrs *each = interfaces; each; each = each->ifa_next) count++;
  struct if_nameindex *names = calloc(count + 1, sizeof *names), *last = names;
  for (struct ifaddrs *each = interfaces; names && each; each = each->ifa_next) {
    if (each->ifa_addr && each->ifa_addr->sa_family != FAMILY_PACKET) continue;
    *last++ = (struct if_nameindex){ ((struct interface *)each)->index, strdup(each->ifa_name) };
  }
  freeifaddrs(interfaces);
  return names;
}

void if_freenameindex(struct if_nameindex *interfaces) {
  for (struct if_nameindex *each = interfaces; each->if_name; each++) free(each->if_name);
  free(interfaces);
}
