#ifndef CLIENT_IDE_SYS_UN_H
#define CLIENT_IDE_SYS_UN_H

#include <string.h>
#include <sys/socket.h>

#define __wasilibc___struct_sockaddr_un_h
struct sockaddr_un {
  sa_family_t sun_family;
  char sun_path[108];
};
#define SUN_LEN(address) (sizeof(sa_family_t) + strlen((address)->sun_path))

#endif
