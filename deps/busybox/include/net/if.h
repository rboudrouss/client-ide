#pragma once
#define IFNAMSIZ 16
#define IF_NAMESIZE 16
struct ifreq { char ifr_name[IFNAMSIZ]; };
