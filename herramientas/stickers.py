"""Galería de stickers del catálogo: recorta cada sticker de las hojas A4 y los junta en una imagen por hoja.

Uso (en local, cada vez que cambien las hojas; el resultado se sube con el resto de la web):

    python -E proyectos/catalogo-web/repo/herramientas/stickers.py ["E:/Claude/Claude Code/Stickers/hojas/jpg"]

Lee Hoja_01.jpg, Hoja_02.jpg… (A4 a 300 ppp, CMYK o RGB, fondo blanco). Cada sticker es una mancha separada
por blanco (su línea de corte gris la cierra): se detecta, se recorta, se le quita el blanco de fuera de la
línea de corte y se coloca en una celda de 200 px. Las celdas de cada hoja forman una sola imagen WebP
(web/img/stickers/hoja-01.webp), en filas de 4, en el orden de la hoja (de arriba abajo y de izquierda a
derecha). Así la galería pide 14 imágenes pequeñas en vez de cientos, y solo cuando el cliente la abre.

El código de cada sticker es H<hoja>-<posición>, por ejemplo H03-07: el 7.º sticker de la hoja 3.
Escribe la lista en datos/stickers.json (solo números, sin imágenes), que construir.py mete en la web.
"""
import json
import re
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

REPO = Path(__file__).resolve().parent.parent
ORIGEN = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(r"E:\Claude\Claude Code\Stickers\hojas\jpg")
DESTINO = REPO / "web" / "img" / "stickers"
CELDA, COLUMNAS, MARGEN = 200, 4, 8   # px de cada celda, celdas por fila y aire dentro de la celda


def a_rgb(ruta):
    im = Image.open(ruta)
    if im.mode == "CMYK":
        # Los JPG CMYK de Photoshop suelen venir invertidos; si al convertir sale casi negro, se invierte
        rgb = im.convert("RGB")
        if np.asarray(rgb.resize((64, 64))).mean() < 60:
            from PIL import ImageChops
            rgb = ImageChops.invert(im).convert("RGB")
        return rgb
    return im.convert("RGB")


def stickers_de(hoja):
    """Cajas (x0, y0, x1, y1) de cada sticker, en el orden de lectura de la hoja."""
    k = 4                                              # se detecta a un cuarto del tamaño (rápido y suficiente)
    peq = np.asarray(hoja.resize((hoja.width // k, hoja.height // k), Image.BILINEAR)).astype(int)
    tinta = peq.min(axis=2) < 236                       # todo lo que no es blanco (la línea de corte incluida)
    tinta = ndimage.binary_closing(tinta, iterations=3)
    tinta = ndimage.binary_fill_holes(tinta)
    etiquetas, n = ndimage.label(tinta)
    cajas = []
    for sl in ndimage.find_objects(etiquetas):
        h, w = sl[0].stop - sl[0].start, sl[1].stop - sl[1].start
        if w * h < 900:                                  # motas sueltas
            continue
        cajas.append((sl[1].start * k, sl[0].start * k, sl[1].stop * k, sl[0].stop * k))
    # Orden de lectura: se agrupan en filas por su centro vertical
    cajas.sort(key=lambda c: (c[1] + c[3]) / 2)
    filas, actual = [], []
    for c in cajas:
        cy = (c[1] + c[3]) / 2
        if actual and cy - (actual[-1][1] + actual[-1][3]) / 2 > (c[3] - c[1]) * 0.5:
            filas.append(actual)
            actual = []
        actual.append(c)
    if actual:
        filas.append(actual)
    return [c for fila in filas for c in sorted(fila, key=lambda c: c[0])]


def recorte(hoja, caja, giro=None):
    """El sticker sobre fondo transparente: se quita el blanco que queda fuera de su línea de corte.
    giro: «antihorario» u «horario» para enderezar los que están girados en la hoja."""
    x0, y0, x1, y1 = caja
    pad = 6
    im = hoja.crop((max(0, x0 - pad), max(0, y0 - pad), min(hoja.width, x1 + pad), min(hoja.height, y1 + pad)))
    if giro == "antihorario":
        im = im.transpose(Image.ROTATE_90)
    elif giro == "horario":
        im = im.transpose(Image.ROTATE_270)
    im.thumbnail((CELDA * 2, CELDA * 2), Image.LANCZOS)  # se trabaja a 400 px y luego se reduce
    a = np.asarray(im).astype(int)
    blanco = a.min(axis=2) >= 236
    lab, _ = ndimage.label(blanco)
    borde = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
    fuera = np.isin(lab, list(borde))
    alfa = np.where(fuera, 0, 255).astype(np.uint8)
    alfa = np.asarray(Image.fromarray(alfa).filter(__import__("PIL.ImageFilter", fromlist=["x"]).GaussianBlur(0.8)))
    rgba = Image.fromarray(np.dstack([a.astype(np.uint8), alfa]), "RGBA")
    rgba.thumbnail((CELDA - 2 * MARGEN, CELDA - 2 * MARGEN), Image.LANCZOS)
    return rgba


def main():
    hojas = sorted(ORIGEN.glob("*.jpg"), key=lambda p: int(re.sub(r"\D", "", p.stem) or 0))
    if not hojas:
        sys.exit(f"ERROR: no hay hojas .jpg en {ORIGEN}")
    ajustes = json.loads((Path(__file__).with_name("stickers-ajustes.json")).read_text(encoding="utf-8"))
    giros = {c: sentido for sentido, codigos in ajustes["giros"].items() for c in codigos}
    DESTINO.mkdir(parents=True, exist_ok=True)
    for viejo in DESTINO.glob("hoja-*.webp"):
        viejo.unlink()
    lista, total_kb, todos = [], 0, []
    for i, ruta in enumerate(hojas, 1):
        hoja = a_rgb(ruta)
        cajas = stickers_de(hoja)
        filas = -(-len(cajas) // COLUMNAS)
        atlas = Image.new("RGBA", (CELDA * COLUMNAS, CELDA * filas), (0, 0, 0, 0))
        for j, c in enumerate(cajas):
            codigo = f"H{i:02d}-{j + 1:02d}"
            todos.append(codigo)
            s = recorte(hoja, c, giros.get(codigo))
            cx, cy = (j % COLUMNAS) * CELDA, (j // COLUMNAS) * CELDA
            atlas.alpha_composite(s, (cx + (CELDA - s.width) // 2, cy + (CELDA - s.height) // 2))
        salida = DESTINO / f"hoja-{i:02d}.webp"
        atlas.save(salida, "WEBP", quality=74, method=6)
        kb = salida.stat().st_size // 1024
        total_kb += kb
        lista.append({"n": f"{i:02d}", "total": len(cajas)})
        print(f"{ruta.name}: {len(cajas)} stickers · {salida.name} {kb} KB")
    # Categorías: cada sticker en una sola; los que falten, en «Otros»
    categorias, vistos = [], set()
    for cat in ajustes["categorias"]:
        cods = [c for c in cat["codigos"] if c in todos and c not in vistos]
        repes = [c for c in cat["codigos"] if c in vistos]
        if repes:
            print(f'AVISO: {", ".join(repes)} ya está en otra categoría (se queda en la primera)')
        inexistentes = [c for c in cat["codigos"] if c not in todos]
        if inexistentes:
            print(f'AVISO: {", ".join(inexistentes)} no existe en las hojas')
        vistos.update(cods)
        if cods:
            categorias.append({"nombre": cat["nombre"], "codigos": cods})
    sueltos = [c for c in todos if c not in vistos]
    if sueltos:
        print(f'AVISO: sin categoría (salen en «Otros»): {", ".join(sueltos)}')
        categorias.append({"nombre": "Otros", "codigos": sueltos})
    (REPO / "datos" / "stickers.json").write_text(
        json.dumps({"celda": CELDA, "columnas": COLUMNAS, "hojas": lista, "categorias": categorias},
                   ensure_ascii=False, indent=1) + "\n",
        encoding="utf-8")
    print(f"Total: {sum(h['total'] for h in lista)} stickers en {len(lista)} imágenes, {total_kb} KB")


if __name__ == "__main__":
    main()
