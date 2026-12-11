"""Construye la web del catálogo en _site/ a partir de datos/catalogo.json y web/.

Uso:
  python herramientas/construir.py            usa la tasa guardada en datos/tasa.json
  python herramientas/construir.py --eltoque  antes busca la tasa más reciente de elTOQUE

Precios: el catálogo está en USD; la web solo muestra CUP = USD × tasa, redondeado
siempre hacia arriba a la decena (3256 → 3260). La tasa es la informal de elTOQUE,
leída de la vista pública de su canal de Telegram (igual que contabilidad/vales.py).
Si elTOQUE no responde, se queda la última tasa guardada (y si no hay, tasa_respaldo).
Los archivos publicados no contienen precios en USD ni la tasa.
"""
import base64, hashlib, html, json, math, re, shutil, sys, unicodedata
import urllib.error, urllib.request
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
DATOS, WEB, SALIDA = RAIZ / "datos", RAIZ / "web", RAIZ / "_site"
CANAL = "https://t.me/s/eltoquecom"


def tasa_eltoque(max_paginas=6):
    """(fecha "YYYY-MM-DD", tasa) de la publicación de tasas informales más reciente, o None."""
    antes, vistas = None, {}
    for _ in range(max_paginas):
        url = CANAL + (f"?before={antes}" if antes else "")
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                pagina = r.read().decode("utf-8", "replace")
        except (urllib.error.URLError, TimeoutError) as e:
            print(f"AVISO: no pude leer el canal de elTOQUE: {e}")
            return None
        for b in re.split(r'class="tgme_widget_message_wrap', pagina):
            texto = re.sub(r"<[^>]+>", " ", html.unescape(re.sub(r"<br\s*/?>", "\n", b)))
            if "tasas de mercado informal" not in texto.lower():
                continue
            mf = re.search(r"Fecha:\s*(\d{1,2})/(\d{1,2})/(\d{4})", texto)
            mu = re.search(r"USD:\s*([\d.,]+)\s*CUP", texto)
            if mf and mu:
                d = f"{mf.group(3)}-{int(mf.group(2)):02d}-{int(mf.group(1)):02d}"
                vistas.setdefault(d, float(mu.group(1).replace(",", "")))
        if vistas:
            d = max(vistas)
            return d, vistas[d]
        ids = [int(x) for x in re.findall(r'data-post="eltoquecom/(\d+)"', pagina)]
        if not ids:
            break
        antes = min(ids)
    print("AVISO: no encontré la publicación de tasas en el canal de elTOQUE")
    return None


def a_cup(usd, tasa):
    if usd is None:
        return None
    return int(math.ceil(round(usd * tasa, 6) / 10) * 10)


def slug(s):
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")


def variante(v, tasa):
    cup = a_cup(v["usd"], tasa)
    antes = a_cup(v.get("antes"), tasa)
    out = {"n": v.get("nombre"), "cup": cup, "vale": v["vale"]}
    if antes and antes > cup:
        out["antes"] = antes
    if v.get("foto"):
        out["foto"] = v["foto"]
    if v.get("express"):
        out["ex"] = variante({**v["express"], "nombre": None}, tasa)
    return out


def datos_publicos(c, tasa):
    productos = []
    for p in c["productos"]:
        estado = p.get("estado", "activo")
        if estado == "oculto":
            continue
        variantes = p.get("variantes") or [{k: p[k] for k in ("usd", "antes", "vale", "express") if k in p}]
        q = {
            "id": p["id"], "cat": p["categoria"], "nombre": p["nombre"], "foto": p["foto"],
            "desc": p.get("descripcion", ""), "v": [variante(v, tasa) for v in variantes],
        }
        if estado == "agotado":
            q["agotado"] = True
        for k_in, k_out in (("destacado", "dest"), ("campos", "campos"), ("contiene", "contiene")):
            if p.get(k_in):
                q[k_out] = p[k_in]
        productos.append(q)

    xl = c["posters_xl"]
    for t in xl["titulos"]:
        estado = t.get("estado", "activo")
        if estado == "oculto":
            continue
        q = {
            "id": "xl-" + slug(t["t"]), "cat": "posters-xl", "nombre": t["t"], "foto": t["foto"],
            "desc": "Póster de 30×45 cm ya impreso y listo para llevar.",
            "v": [variante({"usd": t.get("usd", xl["usd"]), "antes": t.get("antes"),
                            "vale": f'{xl["vale"]}: {t["t"]}'}, tasa)],
        }
        if estado == "agotado":
            q["agotado"] = True
        productos.append(q)

    n = c["negocio"]
    d = c["diseno_usd"]
    return {
        "negocio": {k: n[k] for k in ("nombre", "submarca", "lema", "lugar", "whatsapp", "instagram",
                                       "email", "grupo_whatsapp", "horario", "domicilio", "recogida", "cintillo")}
                   | {"tarjeta_api": n.get("tarjeta_api", "")},
        "evento": n["evento"] if n.get("evento", {}).get("activo") else None,
        "categorias": c["categorias"],
        "productos": productos,
        "resenas": c["resenas"],
        # el rango de diseño se redondea a la centena: es orientativo
        "diseno": {"desde": int(math.ceil(d["desde"] * tasa / 100) * 100),
                   "hasta": int(math.ceil(d["hasta"] * tasa / 100) * 100)},
    }


def miniaturas(lado=320, posters=()):
    """Copias de 320 px de cada foto para tarjetas, banners y carrito (en el móvil se ven a unos
    150-200 px; 320 px sigue nítido en pantallas 2x y pesa menos de la mitad que la foto de 480 px).
    En los pósters XL (`posters`) la foto es un cuadrado de 480 px con el póster de 298×448 en el
    centro y franjas negras alrededor: la miniatura se queda solo con el póster.
    Si Pillow no está instalado, la web usa las fotos de 480 px y avisa."""
    try:
        from PIL import Image
    except ImportError:
        print("AVISO: falta Pillow; las tarjetas usarán las fotos de 480 px")
        return False
    destino = SALIDA / "img" / "mini"
    destino.mkdir(parents=True, exist_ok=True)
    total = 0
    for foto in (WEB / "img").glob("*.webp"):
        im = Image.open(foto).convert("RGBA")
        # lo transparente sale blanco, no negro
        im = Image.alpha_composite(Image.new("RGBA", im.size, "white"), im).convert("RGB")
        if foto.stem in posters and im.size[0] == im.size[1]:
            k = im.size[0] / 480
            im = im.crop((round(91 * k), round(16 * k), round(389 * k), round(464 * k)))
        im.thumbnail((lado, lado), Image.LANCZOS)
        im.save(destino / foto.name, "WEBP", quality=72, method=6)
        total += (destino / foto.name).stat().st_size
    print(f"Miniaturas de {lado} px: {total // 1024} KB")
    return True


def grandes():
    """Fotos de 800 px (web/img/grande/) que se ven al abrir un producto; las tarjetas siguen con las
    pequeñas. Solo cuenta una grande si sigue siendo la misma foto que la de 480 px: si Daniel cambia
    una foto desde la app de gestión, se ve la nueva (de 480 px) y no la grande antigua."""
    carpeta = WEB / "img" / "grande"
    if not carpeta.exists():
        return []
    try:
        from PIL import Image, ImageChops, ImageStat
    except ImportError:
        return []

    def muestra(ruta):
        im = Image.open(ruta).convert("RGBA")
        im = Image.alpha_composite(Image.new("RGBA", im.size, "white"), im).convert("RGB")
        return im.resize((64, 64), Image.LANCZOS)

    validas, viejas = [], []
    for g in sorted(carpeta.glob("*.webp")):
        normal = WEB / "img" / g.name
        if not normal.exists():
            continue
        d = sum(ImageStat.Stat(ImageChops.difference(muestra(g), muestra(normal))).mean) / 3
        (validas if d <= 8 else viejas).append(g.stem)
    if viejas:
        print("AVISO: fotos grandes que ya no coinciden con la de web/img (se usa la pequeña):", ", ".join(viejas))
    print(f"Fotos grandes para la ficha: {len(validas)}")
    return validas


def incrustar(plantilla, css, js, datos):
    datos_js = "window.CAT=" + json.dumps(datos, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/") + ";"
    return (plantilla.replace("/*ESTILOS*/", css)
                     .replace("/*DATOS*/", datos_js)
                     .replace("/*APP*/", js.replace("</script", "<\\/script")))


# Política de seguridad (CSP) de cada página. GitHub Pages no deja poner cabeceras, así que va en una
# etiqueta <meta>. Solo se ejecutan los <script> de la propia página (por su huella sha256): aunque
# alguien colara código en un texto, el navegador no lo ejecutaría ni podría mandar datos a otro sitio.
APPS_SCRIPT = "https://script.google.com https://script.googleusercontent.com"
CONEXIONES = {
    "index.html": "'self' " + APPS_SCRIPT,       # copia del pedido para la tarjeta de fidelidad
    "diseno/index.html": "'self'",
    "admin/index.html": "'self' https://api.github.com " + APPS_SCRIPT,
}


def con_csp(texto, salida):
    huellas = " ".join("'sha256-" + base64.b64encode(hashlib.sha256(s.encode("utf-8")).digest()).decode() + "'"
                       for s in re.findall(r"<script>(.*?)</script>", texto, flags=re.S))
    politica = ("default-src 'self'; script-src " + huellas + "; style-src 'self' 'unsafe-inline'; "
                "img-src 'self' data: blob:; font-src 'self'; connect-src " + CONEXIONES[salida] + "; "
                "manifest-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'")
    meta = ('<meta http-equiv="Content-Security-Policy" content="' + politica + '">\n'
            '<meta name="referrer" content="strict-origin-when-cross-origin">\n')
    texto, n = re.subn(r'<meta charset="utf-8">\r?\n', lambda m: m.group(0) + meta, texto, count=1)
    if not n:
        sys.exit(f"ERROR: {salida} no tiene <meta charset=\"utf-8\"> para colocar la política de seguridad")
    return texto


def tasa_creible(nueva, anterior):
    """Evita publicar precios absurdos si elTOQUE cambia de formato o publica un dato erróneo."""
    if not 100 <= nueva <= 5000:
        return False
    return not anterior or abs(nueva - anterior) / anterior <= 0.35


def compactar_css(css):
    css = re.sub(r"/\*.*?\*/", "", css, flags=re.S)
    css = re.sub(r"\s*\n\s*", "\n", css)
    return css.strip()


def main():
    c = json.loads((DATOS / "catalogo.json").read_text(encoding="utf-8"))
    tasa_archivo = DATOS / "tasa.json"
    guardada = json.loads(tasa_archivo.read_text(encoding="utf-8")) if tasa_archivo.exists() else {}

    if "--eltoque" in sys.argv:
        r = tasa_eltoque()
        if r:
            fecha, tasa = r
            if not tasa_creible(tasa, guardada.get("tasa")):
                print(f"AVISO: descarto la tasa {tasa} de elTOQUE ({fecha}) por ser poco creíble; sigo con {guardada.get('tasa')}")
            elif guardada.get("tasa") != tasa or guardada.get("fecha") != fecha:
                guardada = {"tasa": tasa, "fecha": fecha, "fuente": "elTOQUE (canal de Telegram)"}
                tasa_archivo.write_text(json.dumps(guardada, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
            print(f"Tasa de elTOQUE del {fecha}: {tasa}")
    tasa = guardada.get("tasa") or c["tasa_respaldo"]
    print(f"Precios calculados con la tasa {tasa} ({guardada.get('fecha', 'tasa de respaldo')})")

    datos = datos_publicos(c, tasa)
    faltan = sorted({p["foto"] for p in datos["productos"]} | {v["foto"] for p in datos["productos"] for v in p["v"] if v.get("foto")}
                    | {k["banner"] for k in datos["categorias"]})
    faltan = [f for f in faltan if not (WEB / "img" / f"{f}.webp").exists()]
    if faltan:
        sys.exit(f"ERROR: faltan fotos en web/img/: {', '.join(faltan)}")

    if SALIDA.exists():
        shutil.rmtree(SALIDA)
    shutil.copytree(WEB, SALIDA, ignore=shutil.ignore_patterns("*.css", "app.js", "diseno.js", "admin.js", "*.plantilla.html"))
    datos["miniaturas"] = miniaturas(posters={t["foto"] for t in c["posters_xl"]["titulos"]})
    datos["grandes"] = grandes()

    base = c["negocio"].get("ruta_web", "/catalogo/")
    css = compactar_css((WEB / "estilos.css").read_text(encoding="utf-8")).replace("__BASE__", base)
    paginas = {
        "index.html": ("index.plantilla.html", "app.js", datos),
        "diseno/index.html": ("diseno/index.plantilla.html", "diseno.js",
                              {"negocio": datos["negocio"], "diseno": datos["diseno"], "resenas": datos["resenas"]}),
        # App de gestión: no lleva el catálogo dentro; lo lee de GitHub con el permiso de Daniel.
        "admin/index.html": ("admin/index.plantilla.html", "admin.js",
                             {"repo": c["negocio"].get("repo", "MerakiDesigns-cu/catalogo"), "url": c["negocio"].get("url", ""),
                              "tarjeta_api": c["negocio"].get("tarjeta_api", ""), "tarjeta_web": c["negocio"].get("tarjeta_web", "")}),
    }
    huella = hashlib.sha1()
    for salida, (plantilla, js, d) in paginas.items():
        texto = incrustar((WEB / plantilla).read_text(encoding="utf-8"), css,
                          (WEB / js).read_text(encoding="utf-8"), d).replace("__BASE__", base)
        texto = con_csp(texto.replace("__URL__", c["negocio"].get("url", "")), salida)
        (SALIDA / salida).parent.mkdir(parents=True, exist_ok=True)
        (SALIDA / salida).write_text(texto, encoding="utf-8")
        huella.update(texto.encode("utf-8"))
        print(f"{salida}: {len(texto.encode('utf-8')) // 1024} KB")
    # Los logos van en la caché del móvil: si cambian, la versión también tiene que cambiar.
    for logo in sorted((WEB / "logos").glob("*")):
        huella.update(logo.read_bytes())

    sw =(SALIDA / "sw.js").read_text(encoding="utf-8").replace("__VERSION__", huella.hexdigest()[:10])
    (SALIDA / "sw.js").write_text(sw, encoding="utf-8")
    (SALIDA / ".nojekyll").write_text("", encoding="utf-8")
    print(f"Listo: {sum(1 for _ in SALIDA.rglob('*') if _.is_file())} archivos en _site/")


if __name__ == "__main__":
    main()
