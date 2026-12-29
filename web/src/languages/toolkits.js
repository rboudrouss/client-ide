import { FRAMEWORKS } from './frameworks.js';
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

const toolkit = (name, packages, file, content) => ({ name, packages, file, content, ids: [], extensions: [] });

export const TOOLKITS = [
  toolkit('GTK', ['gtk4.0-dev', 'adwaita-icon-theme'], 'hello-gtk.c', gtk),
  toolkit('LÖVE', ['love'], 'hello-love/main.lua', love),
  toolkit('Matplotlib', ['py3-matplotlib-tk', 'py3-pillow'], 'hello-matplotlib.py', matplotlib),
  toolkit('Pygame', ['py3-pygame'], 'hello-pygame.py', pygame),
  toolkit('PyQt', ['py3-qt6'], 'hello-pyqt.py', pyqt),
  toolkit('Qt', ['qt6-qtbase-dev'], 'hello-qt.cpp', qt),
  toolkit('Raylib', ['raylib-dev'], 'hello-raylib.c', raylib),
  toolkit('SDL', ['sdl3-dev'], 'hello-sdl.c', sdl),
  toolkit('Swing', ['openjdk21'], 'Swing.java', swing),
  toolkit('Tkinter', [], 'hello-tkinter.py', tkinter),
];

export const KNOWN_PUBLISHERS = [...new Set([...LANGUAGES, ...FRAMEWORKS].flatMap(({ extensions }) => extensions.map((id) => id.split('.')[0].toLowerCase())))];

export const languageNamed = (name) => [...LANGUAGES, ...FRAMEWORKS, ...TOOLKITS].find((language) => language.name.toLowerCase() === name?.toLowerCase());
