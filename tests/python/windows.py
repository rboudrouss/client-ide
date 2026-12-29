import threading
import tkinter as tk
import turtle
from tkinter import font, ttk

import matplotlib.pyplot as plt
from matplotlib.backends.backend_tkagg import FigureCanvasTkAgg
from PIL import Image, ImageTk

events = []
root = tk.Tk()
root.title("Où ça ?")
print(root.title(), root.tk.call("info", "patchlevel"), root.tk.call("tk", "windowingsystem"))
print(font.Font(family="DejaVu Sans", size=20).measure("Ici ✓"), font.nametofont("TkDefaultFont").actual("family"))

entry = ttk.Entry(root)
entry.pack()
button = ttk.Button(root, text="Go", command=lambda: events.append(entry.get()))
button.pack()
canvas = tk.Canvas(root, width=200, height=100)
canvas.pack()
oval = canvas.create_oval(10, 10, 60, 60, fill="tomato")
canvas.bind("<Button-1>", lambda event: events.append((event.x, event.y)))
picture = ImageTk.PhotoImage(Image.new("RGB", (30, 20), "navy"))
tk.Label(root, image=picture).pack()
root.update()
print(canvas.winfo_width(), canvas.bbox(oval), root.tk.eval(f"{picture} get 3 3"))

entry.insert(0, "été")
button.invoke()
canvas.event_generate("<Button-1>", x=12, y=34)
thread = threading.Thread(target=lambda: root.after(0, events.append, "from a thread"))
root.after(10, thread.start)
root.after(500, root.quit)
root.mainloop()
thread.join()
root.clipboard_append("copied")
print(events, root.clipboard_get(), root.tk.eval("exec echo from a program"))
root.destroy()

turtle.speed(0)
turtle.circle(50, 90)
print(turtle.pos(), len(turtle.getcanvas().find_all()))
turtle.bye()

figure, axes = plt.subplots()
axes.plot([1, 3, 2])
figure.canvas.draw()
print(plt.get_backend(), isinstance(figure.canvas, FigureCanvasTkAgg), figure.canvas.get_width_height())
figure.canvas.get_tk_widget().after(100, plt.close)
plt.show()
