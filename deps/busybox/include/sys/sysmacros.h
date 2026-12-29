#pragma once
#define major(device) ((unsigned)(((device) >> 8) & 0xfff))
#define minor(device) ((unsigned)(((device) & 0xff) | (((device) >> 12) & 0xfff00)))
#define makedev(high, low) ((dev_t)(((high) & 0xfff) << 8 | ((low) & 0xff) | (((dev_t)(low) & 0xfff00) << 12)))
#define _IOW(type, number, size) (1u << 30 | sizeof(size) << 16 | (type) << 8 | (number))
