import hashlib
import io

import matplotlib

matplotlib.use("agg")
import matplotlib.pyplot as plt
import numpy as np
from matplotlib import tri
from PIL import Image, ImageDraw, ImageFilter, ImageFont, features

x = np.linspace(0, 6, 200)
figure, axes = plt.subplots(2, 2, layout="constrained")
axes[0, 0].plot(x, np.sin(x), label=r"$\sin(x)^2 + \alpha$")
axes[0, 0].legend()
axes[0, 1].contourf(np.outer(np.sin(x), np.cos(x)))
axes[1, 0].imshow(np.arange(100).reshape(10, 10), interpolation="bilinear")
points = np.random.RandomState(1).rand(2, 30)
axes[1, 1].triplot(tri.Triangulation(*points))
axes[1, 1].set_title("Triangulation")
figure.canvas.draw()
drawing = np.asarray(figure.canvas.buffer_rgba())
print(drawing.shape, drawing.dtype, round(float(drawing.mean()), 1))

picture = Image.fromarray(drawing).convert("RGB")
for name, options in ("PNG", {}), ("JPEG", {"quality": 95}), ("WEBP", {"lossless": True}), ("GIF", {}), ("BMP", {}):
    file = io.BytesIO()
    picture.save(file, name, **options)
    again = Image.open(io.BytesIO(file.getvalue())).convert("RGB")
    print(name, again.size, float(np.abs(np.asarray(again, int) - np.asarray(picture, int)).mean().round(1)))
print(hashlib.sha256(picture.resize((99, 77), Image.Resampling.LANCZOS).filter(ImageFilter.GaussianBlur(2)).tobytes()).hexdigest())
text = Image.new("L", (200, 40))
ImageDraw.Draw(text).text((5, 5), "Hello", font=ImageFont.truetype(matplotlib.get_data_path() + "/fonts/ttf/DejaVuSans.ttf", 24), fill=255)
print(text.getbbox(), round(float(np.asarray(text).mean()), 1), features.check("jpg"), features.check("webp"))
try:
    Image.open(io.BytesIO(b"\xff\xd8\xff\xe0" + b"nothing" * 20)).load()
except OSError as error:
    print(type(error).__name__)
