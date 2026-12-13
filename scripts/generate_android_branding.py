"""Gera ícones Android a partir do emblema oficial Fênix armazenado como SVG."""
from io import BytesIO
from pathlib import Path
import cairosvg
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "public" / "fenix-emblema.svg"
RES = ROOT / "android" / "app" / "src" / "main" / "res"

def logo_pixels(size):
    raster = cairosvg.svg2png(url=str(SOURCE), output_width=size, output_height=round(size * 623 / 710))
    image = Image.open(BytesIO(raster)).convert("RGBA")
    # O SVG tem margens transparentes: cortar antes do redimensionamento.
    bounds = image.getbbox()
    if bounds:
        image = image.crop(bounds)
    return image

def make_canvas(size, use_safe_zone=False):
    background = Image.new("RGBA", (size, size), "white")
    # Ícone adaptativo: o símbolo precisa ficar dentro da zona segura de 66/108.
    fraction = 0.595 if use_safe_zone else 0.84
    symbol = logo_pixels(size * 3)
    symbol.thumbnail((round(size * fraction), round(size * fraction)), Image.Resampling.LANCZOS)
    x = (size - symbol.width) // 2
    y = (size - symbol.height) // 2 - round(size * 0.012)  # correção óptica para centralizar o círculo
    background.alpha_composite(symbol, (x, y))
    return background

DENSITIES = {
    "mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192
}
for density, px in DENSITIES.items():
    folder = RES / f"mipmap-{density}"
    folder.mkdir(parents=True, exist_ok=True)
    icon = make_canvas(px)
    icon.save(folder / "ic_launcher.png", "PNG")
    # Android aplica máscara circular ao ícone round.
    icon.save(folder / "ic_launcher_round.png", "PNG")
    foreground = make_canvas(round(px * 108 / 48), use_safe_zone=True)
    foreground.save(folder / "ic_launcher_foreground.png", "PNG")

anydpi = RES / "mipmap-anydpi-v26"
anydpi.mkdir(parents=True, exist_ok=True)
for name in ("ic_launcher.xml", "ic_launcher_round.xml"):
    (anydpi / name).write_text(
        '<?xml version="1.0" encoding="utf-8"?>\n'
        '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n'
        '  <background android:drawable="@android:color/white" />\n'
        '  <foreground android:drawable="@mipmap/ic_launcher_foreground" />\n'
        '</adaptive-icon>\n',
        encoding="utf-8"
    )
print("Ícones Android atualizados com o emblema Fênix")
