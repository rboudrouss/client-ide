import { LANGUAGES } from './list.js';
import gtk from './toolkits/gtk.c?raw';
import love from './toolkits/love.lua?raw';
import matplotlib from './toolkits/matplotlib.py?raw';
import pygame from './toolkits/pygame.py?raw';
import pyqt from './toolkits/pyqt.py?raw';
import qt from './toolkits/qt.cpp?raw';
import raylib from './toolkits/raylib.c?raw';
import sdl from './toolkits/sdl.c?raw';
import swing from './toolkits/Swing.java?raw';
import tkinter from './toolkits/tkinter.py?raw';

const toolkit = (name, packages, file, run, content) => ({ name, packages, file, run, content, ids: [], extensions: [] });

export const TOOLKITS = [
  toolkit('GTK', ['gtk4.0-dev', 'adwaita-icon-theme'], 'hello-gtk.c', 'cc hello-gtk.c -o hello-gtk $(pkg-config --cflags --libs gtk4) && ./hello-gtk', gtk),
  toolkit('LÖVE', ['love'], 'hello-love/main.lua', 'love hello-love', love),
  toolkit('Matplotlib', ['py3-matplotlib-tk', 'py3-pillow'], 'hello-matplotlib.py', 'python hello-matplotlib.py', matplotlib),
  toolkit('Pygame', ['py3-pygame'], 'hello-pygame.py', 'python hello-pygame.py', pygame),
  toolkit('PyQt', ['py3-qt6'], 'hello-pyqt.py', 'python hello-pyqt.py', pyqt),
  toolkit('Qt', ['qt6-qtbase-dev'], 'hello-qt.cpp', 'c++ -fPIC hello-qt.cpp -o hello-qt $(pkg-config --cflags --libs Qt6Widgets) && ./hello-qt', qt),
  toolkit('Raylib', ['raylib-dev'], 'hello-raylib.c', 'cc hello-raylib.c -o hello-raylib -lraylib -lm && ./hello-raylib', raylib),
  toolkit('SDL', ['sdl3-dev'], 'hello-sdl.c', 'cc hello-sdl.c -o hello-sdl -lSDL3 && ./hello-sdl', sdl),
  toolkit('Swing', ['openjdk21'], 'Swing.java', 'java Swing.java', swing),
  toolkit('Tkinter', ['python3-tkinter'], 'hello-tkinter.py', 'python hello-tkinter.py', tkinter),
];

export const languageNamed = (name) => [...LANGUAGES, ...TOOLKITS].find((language) => language.name.toLowerCase() === name?.toLowerCase());
