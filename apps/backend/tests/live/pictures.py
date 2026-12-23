"""Pictures with a known content, drawn here so that an answer can be checked."""

import base64
import io

from PIL import Image, ImageDraw, ImageFont

SIZE = (640, 400)


def _canvas() -> tuple[Image.Image, ImageDraw.ImageDraw]:
    image = Image.new("RGB", SIZE, "white")
    return image, ImageDraw.Draw(image)


def _font(size: int = 24) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    return ImageFont.load_default(size)


def _data(image: Image.Image) -> str:
    output = io.BytesIO()
    image.save(output, "PNG")
    return base64.b64encode(output.getvalue()).decode()


def screenshot() -> str:
    """The settings of an application."""
    image, draw = _canvas()
    draw.rectangle((0, 0, 640, 50), fill="#234")
    draw.text((20, 12), "Backup Settings", "white", _font())
    draw.text((40, 90), "Schedule:  Weekly", "black", _font())
    draw.text((40, 140), "Folder:  D:\\Photos", "black", _font())
    draw.rounded_rectangle((40, 310, 200, 360), 8, fill="#06c")
    draw.text((62, 320), "Start now", "white", _font())
    return _data(image)


def error() -> str:
    image, draw = _canvas()
    draw.rectangle((60, 90, 580, 300), outline="#b00", width=4)
    draw.text((90, 110), "Error", "#b00", _font(32))
    draw.text((90, 165), "Port 8080 is already in use.", "black", _font())
    draw.text((90, 205), "The server could not start.", "black", _font())
    return _data(image)


def diagram() -> str:
    image, draw = _canvas()
    for index, name in enumerate(("Browser", "Server", "Database")):
        left = 20 + index * 215
        draw.rectangle((left, 150, left + 160, 230), outline="black", width=3)
        draw.text((left + 22, 175), name, "black", _font())
        if index < 2:
            draw.line((left + 160, 190, left + 213, 190), "black", 3)
            draw.polygon(((left + 213, 190), (left + 198, 180), (left + 198, 200)), "black")
    return _data(image)


def chart() -> str:
    image, draw = _canvas()
    draw.text((180, 15), "Bicycles sold in 2025", "black", _font())
    for index, (month, value) in enumerate((("Jan", 20), ("Feb", 35), ("Mar", 80), ("Apr", 50))):
        left = 80 + index * 130
        draw.rectangle((left, 340 - value * 3, left + 80, 340), fill="#357")
        draw.text((left + 22, 310 - value * 3), str(value), "black", _font())
        draw.text((left + 18, 350), month, "black", _font())
    return _data(image)


def mathematics() -> str:
    image, draw = _canvas()
    draw.text((60, 80), "Solve for x:", "black", _font(36))
    draw.text((60, 170), "3x + 5 = 20", "black", _font(56))
    return _data(image)


def code() -> str:
    image, draw = _canvas()
    lines = ("def factorial(n):", "    if n == 0:", "        return 1", "    return n * factorial(n - 1)")
    for index, line in enumerate(lines):
        indent = len(line) - len(line.lstrip())
        draw.text((40 + indent * 13, 80 + index * 44), line.strip(), "black", _font(26))
    return _data(image)
