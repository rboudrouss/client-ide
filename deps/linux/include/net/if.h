#ifndef CLIENT_IDE_NET_IF_H
#define CLIENT_IDE_NET_IF_H

#include <sys/socket.h>

#define IFNAMSIZ 16
#define IF_NAMESIZE IFNAMSIZ
#define SIOCGIFNAME 0x8910
#define SIOCGIFCONF 0x8912
#define SIOCGIFADDR 0x8915
#define SIOCGIFINDEX 0x8933

struct ifreq {
  char ifr_name[IFNAMSIZ];
  union {
    struct sockaddr ifr_addr;
    int ifr_ifindex;
  };
};

struct ifconf {
  int ifc_len;
  union {
    char *ifc_buf;
    struct ifreq *ifc_req;
  };
};

unsigned if_nametoindex(const char *name);
char *if_indextoname(unsigned index, char *name);

#endif
