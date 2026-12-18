"""Render the Handly favicon set from the same geometry as app/icon.svg.

Draws at 8x supersampling with Pillow, then downsamples, so edges stay clean
at 16x16. Run: python3 scripts/make-favicons.py
"""

from PIL import Image, ImageDraw

SS = 8  # supersample factor
BASE = 32  # design grid matches app/icon.svg viewBox

INK = (0x24, 0x35, 0x8F)
WHITE = (255, 255, 255, 255)


def render(size: int) -> Image.Image:
    w = size * SS
    scale = w / BASE
    img = Image.new("RGBA", (w, w), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    # Ticket body: rounded rect x 1..31, y 4..28, rx 4.
    draw.rounded_rectangle(
        [1 * scale, 4 * scale, 31 * scale - 1, 28 * scale - 1], radius=4 * scale, fill=INK
    )
    # Side notches: punch out circles centred on the edges (r 4.5).
    r = 4.5 * scale
    for cx in (1 * scale, 31 * scale):
        cy = 16 * scale
        draw.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(0, 0, 0, 0))

    # The "H": three rounded strokes on the 32-unit grid.
    stroke = 3 * scale
    sr = stroke / 2

    def line(x1, y1, x2, y2):
        draw.line([(x1 * scale, y1 * scale), (x2 * scale, y2 * scale)], fill=WHITE, width=round(stroke))
        for cx, cy in ((x1 * scale, y1 * scale), (x2 * scale, y2 * scale)):
            draw.ellipse([cx - sr, cy - sr, cx + sr, cy + sr], fill=WHITE)

    line(11.5, 10, 11.5, 22)  # left stem
    line(20.5, 10, 20.5, 22)  # right stem
    line(11.5, 16, 20.5, 16)  # crossbar

    return img.resize((size, size), Image.LANCZOS)


def main():
    out = {
        "app/favicon.ico": 256,
        "public/favicon-16x16.png": 16,
        "public/favicon-32x32.png": 32,
        "public/apple-touch-icon.png": 180,
        "public/apple-touch-icon-512x512.png": 512,
        "public/icon-192.png": 192,
        "public/icon-512.png": 512,
    }
    for path, size in out.items():
        img = render(size)
        if path.endswith(".ico"):
            img.save(path, format="ICO", sizes=[(16, 16), (32, 32), (48, 48)])
        else:
            img.save(path, format="PNG")
        print(f"wrote {path} ({size}px)")


if __name__ == "__main__":
    main()
