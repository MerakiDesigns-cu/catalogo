"""Aplica a datos/catalogo.json los cambios de las fichas genéricas (Diseño, 19/12/2026).

- Cada producto de la lista usa su ficha genérica (`fotoLista`): sin tamaño ni cantidad. Al abrirlo
  salen las fotos de siempre (`foto` del producto o de cada opción), que no se tocan.
- El póster personalizado de 15×20 cm tiene su propia foto.
- «Polaroids 5×8 cm» pasa a llamarse «Polaroids».

Es idempotente y solo toca esos campos, así que se puede pasar por encima del catalogo.json que
hay publicado (la app de gestión lo edita) sin pisar los precios ni lo demás:

    python herramientas/fichas_genericas.py [ruta/al/catalogo.json]
"""
import json
import pathlib
import sys

RAIZ = pathlib.Path(__file__).resolve().parent.parent
GENERICAS = [
    "polaroids", "foto-10x15", "iman", "carretes", "poster-personalizado", "poster-album",
    "poster-pelicula-serie", "noche-estrellada", "spotify", "stickers-5", "stickers-7", "stickers-10",
    "nutrition-facts", "exceso", "tarjetas", "tarjetas-hilo", "exhibidor-acrilico", "solapin",
    "stickers-negocio-40",
]


NOMBRES = {
    "polaroids": ("Polaroids 5×8 cm", "Polaroids"),
    "foto-10x15": ("Foto 10×15 cm", "Foto estándar"),
    "stickers-negocio-40": ("40 stickers de hasta 5 cm", "Stickers para tu negocio"),
}


def aplicar(c, webimg):
    cambios = []
    por_id = {p["id"]: p for p in c["productos"]}
    for pid in GENERICAS:
        p = por_id.get(pid)
        if not p:
            continue
        foto = pid + "-generica"
        if not (webimg / f"{foto}.webp").exists():
            sys.exit(f"Falta web/img/{foto}.webp")
        if p.get("fotoLista") != foto:
            p["fotoLista"] = foto
            cambios.append(f"{pid}: fotoLista")
    pp = por_id.get("poster-personalizado")
    if pp:
        for v in pp.get("variantes", []):
            if v.get("nombre", "").startswith("15×20") and v.get("foto") != "poster-personalizado-15x20cm":
                v["foto"] = "poster-personalizado-15x20cm"
                cambios.append("poster-personalizado 15×20: foto")
    # Sin medida en el nombre (Daniel, 19/12). Los stickers de 5, 7 y 10 cm la conservan. El campo `vale` no se toca:
    # lo lee la contabilidad
    for pid, (viejo, nuevo) in NOMBRES.items():
        p = por_id.get(pid)
        if p and p["nombre"] == viejo:
            p["nombre"] = nuevo
            cambios.append(f"{pid}: nombre")
    foto = por_id.get("foto-10x15")
    if foto and foto.get("descripcion") == "Una foto clásica en papel fotográfico.":
        foto["descripcion"] = "Una foto clásica de 10×15 cm en papel fotográfico."
        cambios.append("foto-10x15: descripción")
    return cambios


if __name__ == "__main__":
    ruta = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else RAIZ / "datos" / "catalogo.json"
    crudo = ruta.read_bytes().decode("utf-8")
    c = json.loads(crudo)
    cambios = aplicar(c, RAIZ / "web" / "img")
    if cambios:
        # Se respetan los saltos de línea y el final del archivo que ya tenía, para que solo cambien esas líneas
        texto = json.dumps(c, indent=2, ensure_ascii=False) + ("\n" if crudo.endswith("\n") else "")
        if "\r\n" in crudo:
            texto = texto.replace("\n", "\r\n")
        ruta.write_bytes(texto.encode("utf-8"))
    print(f"{len(cambios)} cambios en {ruta}" + (": " + "; ".join(cambios) if cambios else " (ya estaba aplicado)"))
