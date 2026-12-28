import tkinter as tk

root = tk.Tk()
root.title("Hello from Tkinter")
count = tk.IntVar()
tk.Label(root, text="Hello from Tkinter", font=("DejaVu Sans", 18)).pack(padx=40, pady=(30, 10))
tk.Label(root, textvariable=count, font=("DejaVu Sans", 32)).pack()
tk.Button(root, text="Click me", command=lambda: count.set(count.get() + 1)).pack(pady=(10, 30))
root.mainloop()
