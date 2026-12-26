#include <linux_errno.h>
#include <string.h>
#include "linux.h"

int linux_errno(int error) {
  if (error <= 0) return error;
  if (error > ERRNO_ABSENT_FROM_WASI) return error - ERRNO_ABSENT_FROM_WASI;
  if (error == ENOTCAPABLE) return 1;
  for (int number = 1; number < sizeof wasi_errno; number++)
    if (wasi_errno[number] == error) return number;
  return error;
}

int errno_from_linux(int number) {
  return number > 0 ? error_number(-number) : number;
}

char *__real_strerror(int error);
char *__wrap_strerror(int error) {
  switch (error) {
    case ENOTBLK: return "Block device required";
    case ENOSTR: return "Device not a stream";
    case ENODATA: return "No data available";
    case ETIME: return "Device timeout";
    case ENOSR: return "No streams resources";
    case EBADFD: return "File descriptor in bad state";
    case ESOCKTNOSUPPORT: return "Socket type not supported";
    case EPFNOSUPPORT: return "Protocol family not supported";
    case ESHUTDOWN: return "Cannot send after socket shutdown";
    case EHOSTDOWN: return "Host is down";
    case EUCLEAN: return "Data consistency error";
    case ENAVAIL: return "Resource not available";
    case EREMOTEIO: return "Remote I/O error";
    case ENOMEDIUM: return "No medium found";
    case EMEDIUMTYPE: return "Wrong medium type";
    case ENOKEY: return "Required key not available";
    case EKEYEXPIRED: return "Key has expired";
    case EKEYREVOKED: return "Key has been revoked";
    case EKEYREJECTED: return "Key was rejected by service";
    default: return __real_strerror(error);
  }
}
