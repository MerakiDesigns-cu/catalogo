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
import base64, datetime, hashlib, html, json, math, re, shutil, sys, unicodedata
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
    # «cupFijo»: precio de una promoción, el mismo aunque cambie la tasa
    cup = v.get("cupFijo") or a_cup(v["usd"], tasa)
    antes = v.get("antesFijo") or a_cup(v.get("antes"), tasa)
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
        # «hasta»: último día (hora de La Habana) en que se puede pedir
        hoy = (datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(hours=5)).date().isoformat()
        if p.get("hasta") and p["hasta"] < hoy:
            continue
        variantes = p.get("variantes") or [{k: p[k] for k in ("usd", "antes", "vale", "express", "cupFijo", "antesFijo") if k in p}]
        q = {
            "id": p["id"], "cat": p["categoria"], "nombre": p["nombre"], "foto": p["foto"],
            "desc": p.get("descripcion", ""), "v": [variante(v, tasa) for v in variantes],
        }
        if estado == "agotado":
            q["agotado"] = True
        for k_in, k_out in (("destacado", "dest"), ("campos", "campos"), ("contiene", "contiene"), ("fotoLista", "lista"), ("hasta", "hasta"), ("etiqueta", "etq")):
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
    hoy = (datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(hours=5)).date().isoformat()
    promociones = [p for p in c.get("promociones", []) if not p.get("hasta") or p["hasta"] >= hoy]
    for pr in promociones:
        pr["precios"] = [
            ({"et": q["et"], "cup": [q["cupFijo"]]} | ({"antes": q["antesFijo"]} if q.get("antesFijo") else {}))
            if q.get("cupFijo") else
            {"et": q["et"], "cup": [a_cup(u, tasa) for u in (q["usd"] if isinstance(q["usd"], list) else [q["usd"]])]}
            for q in pr.get("precios", [])]
    return {
        "promociones": promociones,
        "negocio": {k: n[k] for k in ("nombre", "submarca", "lema", "lugar", "whatsapp", "instagram",
                                       "email", "grupo_whatsapp", "horario", "domicilio", "recogida", "cintillo")}
                   | {"tarjeta_api": n.get("tarjeta_api", ""),
                      # La dirección del local, que va en el vale cuando el cliente recoge (Daniel, 18/12). Se puede
                      # cambiar desde catalogo.json › negocio › direccion_local; si falta, esta
                      "direccion_local": n.get("direccion_local", "Calle 88 #515 entre 5taA y 5taB, Playa")},
        # activo pero sin título ni texto (pasa al vaciarlo en la app de gestión): no se muestra
        "evento": n["evento"] if n.get("evento", {}).get("activo") and
                  (n["evento"].get("titulo", "").strip() or n["evento"].get("texto", "").strip()) else None,
        "categorias": c["categorias"],
        "productos": productos,
        "resenas": c["resenas"],
        # el rango de diseño se redondea a la centena: es orientativo
        "diseno": {"desde": int(math.ceil(d["desde"] * tasa / 100) * 100),
                   "hasta": int(math.ceil(d["hasta"] * tasa / 100) * 100)},
    }


PEGATINA_MAS_VENDIDO = "Más<br>vendido"


def mas_vendidos_web(api):
    """Orden de los vales más vendidos en el catálogo (pedidos aprobados, últimas 4 semanas), sin cantidades.
    None si el Apps Script no responde o aún no tiene la acción."""
    try:
        req = urllib.request.Request(api, data=json.dumps({"accion": "mas-vendidos"}).encode(),
                                     headers={"Content-Type": "text/plain;charset=utf-8"})
        with urllib.request.urlopen(req, timeout=40) as r:
            j = json.loads(r.read().decode("utf-8"))
        return j if j.get("ok") else None
    except Exception as e:
        print(f"AVISO: no pude leer los más vendidos del Apps Script: {e}")
        return None


def ofertas_portada(c, productos, mas_vendido, semana):
    """Hasta 4 ofertas para el carrusel de la portada (después del abanico de pósters XL).

    1. Las que Daniel fija en la app de gestión (catalogo.json › portada › fijas), en su orden.
    2. El más vendido (si no está fijado ya).
    3. Una con Express.
    4. El resto, productos en oferta (con precio tachado) que van rotando cada semana.
    Se prefieren los que tienen foto recortada en web/img/portada/ (el producto solo, sin la ficha)."""
    por_id = {p["id"]: p for p in productos}
    recorte = lambda f: (WEB / "img" / "portada" / f"{f}.webp").exists()
    elegidas, usados = [], set()

    def foto_de(p, vi):
        return p["v"][vi].get("foto") or p["foto"]

    def anadir(pid, vi, ex=False, pegatina=None):
        p = por_id.get(pid)
        if not p or p.get("agotado") or pid in usados or not (0 <= vi < len(p["v"])) or len(elegidas) >= 4:
            return False
        v = p["v"][vi]
        ex = ex and bool(v.get("ex"))
        precio = v["ex"] if ex else v
        if not pegatina:
            pegatina = ("Listo<br>hoy mismo" if ex else
                        f'Ahorra<br>{round(100 - 100 * precio["cup"] / precio["antes"])} %' if precio.get("antes") else "Oferta")
        f = foto_de(p, vi)
        o = {"id": pid, "vi": vi, "ex": ex, "pegatina": pegatina, "titulo": p["nombre"],
             "sub": (v.get("n") or "") + (" · Express" if ex else "")}
        if recorte(f):
            from PIL import Image
            with Image.open(WEB / "img" / "portada" / f"{f}.webp") as im:
                o.update(recorte=f, ancho=im.size[0], alto=im.size[1])
        else:
            o["foto"] = f
        elegidas.append(o)
        usados.add(pid)
        return True

    for f in c.get("portada", {}).get("fijas", []):
        anadir(f.get("id"), int(f.get("vi", 0)), bool(f.get("ex")), (f.get("pegatina") or "").strip() or None)
    if mas_vendido:
        anadir(mas_vendido["id"], mas_vendido.get("vi", 0), pegatina=PEGATINA_MAS_VENDIDO)

    def candidatos(filtro, con_recorte):
        lista = sorted((p["id"], i) for p in productos if p["cat"] != "posters-xl" and not p.get("agotado")
                       for i, v in enumerate(p["v"]) if v["cup"] > 0 and filtro(v) and p["id"] not in usados
                       and recorte(foto_de(p, i)) == con_recorte)
        k = semana % len(lista) if lista else 0
        return lista[k:] + lista[:k]   # rota cada semana

    cats = lambda: {por_id[o["id"]]["cat"] for o in elegidas}
    # Orden de preferencia: producto recortado de una categoría que aún no salga, recortado de cualquier
    # categoría, sin recortar de otra categoría y, por último, cualquiera.
    pasadas = [(True, True), (True, False), (False, True), (False, False)]
    for con, variado in pasadas:
        if any(o["ex"] for o in elegidas):
            break
        for pid, vi in candidatos(lambda v: v.get("ex"), con):
            if (not variado or por_id[pid]["cat"] not in cats()) and anadir(pid, vi, ex=True):
                break
    for con, variado in pasadas:
        for pid, vi in candidatos(lambda v: v.get("antes"), con):
            if len(elegidas) >= 4:
                break
            if not variado or por_id[pid]["cat"] not in cats():
                anadir(pid, vi)
    return elegidas


def elegir_mas_vendido(c, productos, ranking, guardado):
    """{id, vi} del más vendido según el ranking del Apps Script; si no hay datos suficientes, el guardado."""
    if not ranking or not ranking.get("suficiente"):
        return guardado
    por_vale = {}
    for p in productos:
        for i, v in enumerate(p["v"]):
            por_vale.setdefault(v["vale"], (p["id"], i))
    for vale in ranking.get("top", []):
        if vale in por_vale:
            pid, vi = por_vale[vale]
            p = next(x for x in productos if x["id"] == pid)
            if p["cat"] == "posters-xl":   # un póster en stock suelto no es «el producto»: se usa el abanico
                continue
            return {"id": pid, "vi": vi}
    return guardado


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


def galeria_stickers():
    """La galería de stickers (la prepara herramientas/stickers.py): solo cuántos hay en cada hoja.
    Las imágenes (web/img/stickers/hoja-NN.webp) no se descargan hasta que el cliente abre la galería.
    None si no está preparada o falta alguna imagen."""
    archivo = DATOS / "stickers.json"
    if not archivo.exists():
        return None
    g = json.loads(archivo.read_text(encoding="utf-8"))
    faltan = [h["n"] for h in g["hojas"] if not (WEB / "img" / "stickers" / f'hoja-{h["n"]}.webp').exists()]
    if faltan:
        print("AVISO: faltan imágenes de la galería de stickers (hojas " + ", ".join(faltan) + "); la galería no sale")
        return None
    print(f'Galería de stickers: {sum(h["total"] for h in g["hojas"])} en {len(g["hojas"])} hojas')
    # cats: [nombre, "H01-02 H01-03 …"] en el orden de stickers-ajustes.json (sin categorías, una por hoja)
    cats = [[c["nombre"], " ".join(c["codigos"])] for c in g.get("categorias", [])] or \
           [[f'Hoja {int(h["n"])}', " ".join(f'H{h["n"]}-{i:02d}' for i in range(1, h["total"] + 1))] for h in g["hojas"]]
    # Cada hoja lleva una huella de su imagen (?v=…): si se regenera, el móvil no usa la copia vieja que guardó
    huella = lambda n: hashlib.sha1((WEB / "img" / "stickers" / f"hoja-{n}.webp").read_bytes()).hexdigest()[:8]
    return {"col": g["columnas"], "hojas": [[h["n"], h["total"], huella(h["n"])] for h in g["hojas"]], "cats": cats}


def esc(s):
    return html.escape(str(s), quote=True).replace("&#x27;", "&#39;")


def medidas_promos(promociones):
    """Ancho y alto de las fotos y logos de las promociones, para que la página reserve su hueco."""
    try:
        from PIL import Image
    except ImportError:
        return {}
    out = {}
    for f in {f for p in promociones for f in [*p.get("fotos", []), p.get("logo")] if f}:
        ruta = WEB / "img" / "promos" / f"{f}.webp"
        if ruta.exists():
            with Image.open(ruta) as im:
                out[f] = list(im.size)
    return dict(sorted(out.items()))


def promo_inicial(x, medidas):
    """La misma tarjeta que promocion() de app.js, sin la cuenta atrás ni los enlaces de WhatsApp."""
    def imagen(f, alt):
        m = medidas.get(f)
        return (f'<img src="img/promos/{esc(f)}.webp" alt="{esc(alt)}"' + (f' width="{m[0]}" height="{m[1]}"' if m else "")
                + ' loading="lazy" decoding="async">')
    precios = "".join(
        f'<p><span>{esc(q["et"])}</span><b>' + (f'<s>{q["antes"]} CUP</s> ' if q.get("antes") else "")
        + (f'de {q["cup"][0]} a {q["cup"][1]} CUP' if len(q["cup"]) > 1 else f'{q["cup"][0]} CUP') + "</b></p>"
        for q in x["precios"])
    hasta = x.get("hasta")
    return ('<article class="promo-colab"><div class="promo-logos"><img src="logos/meraki-horizontal.svg" alt="Meraki Designs" '
            'width="143" height="56">' + ('<b aria-hidden="true">×</b>' + imagen(x["logo"], x["socio"]) if x.get("logo") else "")
            + f'</div><h3>{esc(x["titulo"])}</h3>' + (f'<p>{esc(x["texto"])}</p>' if x.get("texto") else "")
            + f'<div class="promo-fotos n{len(x["fotos"])}">'
            + "".join(imagen(f, "" if i else "Promoción: " + x["titulo"]) for i, f in enumerate(x["fotos"])) + "</div>"
            + f'<div class="promo-precios">{precios}'
            + (f"<small>Hasta el {hasta[8:]}/{hasta[5:7]}</small>" if hasta else "") + "</div><ul>"
            + "".join(f"<li>{esc(t)}</li>" for t in x["puntos"]) + "</ul>"
            + f'<a class="boton" href="#{esc(x.get("producto") or "promociones")}">Haz tu pedido aquí</a>'
            + (f'<small>En colaboración con <a href="https://instagram.com/{esc(x["instagram"])}">@{esc(x["instagram"])}</a></small>'
               if x.get("instagram") else "")
            + ('<p class="promo-cuenta"><span>Esta oferta termina en</span> <b>&nbsp;</b></p>' if hasta else "") + "</article>")


def contenido_inicial(datos):
    """Lo que la página trae ya escrito, antes de que app.js la pinte: así los buscadores leen el catálogo
    sin ejecutar JavaScript y la página no salta al cargar. app.js (pintarInicio) lo sustituye entero por la
    versión completa, así que las clases y las alturas deben ser las mismas (si cambia una, cambia la otra)."""
    n, r = datos["negocio"], datos["resenas"]
    chips, secciones = [], []
    if datos["promociones"]:
        chips.append('<a href="#promociones">Promociones</a>')
        secciones.append('<section class="seccion" id="promociones"><header class="cab-promos"><h2>Promociones</h2>'
                         '<p>Disponibles por tiempo limitado</p></header><div class="promos">'
                         + "".join(promo_inicial(x, datos["medidas"]) for x in datos["promociones"]) + "</div></section>")
    for c in datos["categorias"]:
        ps = [p for p in datos["productos"] if p["cat"] == c["id"]]
        if c.get("oculta") or not ps:
            continue
        chips.append(f'<a href="#{esc(c["id"])}">{esc(c["nombre"])}</a>')
        tarjetas = []
        for p in ps:
            v = min(p["v"], key=lambda x: x["cup"])
            foto = ("img/mini/" if datos["miniaturas"] else "img/") + (p.get("lista") or p["foto"]) + ".webp"
            alt = ("Póster XL de " if p["cat"] == "posters-xl" else "Foto de ") + p["nombre"]
            tarjetas.append(
                f'<a class="tarjeta" href="#{esc(p["id"])}"><div class="marco"><img class="foto" src="{esc(foto)}" '
                f'alt="{esc(alt)}" loading="lazy" decoding="async" width="480" height="480"></div>'
                f'<div class="info"><h3>{esc(p["nombre"])}</h3><div class="precio">'
                f'{"<small>desde</small>" if len(p["v"]) > 1 else ""}<b>{v["cup"]} CUP</b></div></div></a>')
        cabecera = (f'<header class="cabecera-animada"><h2 class="sr">{esc(c["nombre"])}</h2>'
                    f'<div class="anim" data-svg="img/{c["animacion"]}.svg" aria-hidden="true"></div>'
                    f'<p class="anim-texto">{esc(c["texto"])}</p></header>'
                    if re.fullmatch(r"[a-z0-9-]+", c.get("animacion") or "") else
                    f'<header><div><h2>{esc(c["nombre"])}</h2><p>{esc(c["texto"])}</p></div></header>')
        secciones.append(f'<section class="seccion" id="{esc(c["id"])}">{cabecera}'
                         f'<div class="rejilla{" fila" if c.get("fila") else ""}">{"".join(tarjetas)}</div></section>')
    cerrado = n["horario"].get("modo") == "cerrado"
    nota = f'{r["nota"]:.1f}'.replace(".", ",")
    puntos = [f'<li><span class="estado{" cerrado" if cerrado else ""}">{"Cerrado" if cerrado else "Abierto"} ahora</span></li>',
              f'<li class="estrellas"><span class="est">★</span> {nota} · {r["total"]} reseñas</li>']
    if n["domicilio"]:
        puntos.append("<li>Domicilio en La Habana</li>")
    if n["recogida"]:
        puntos.append(f'<li>Recogida en {esc(n["lugar"].split(",")[0])}</li>')
    puntos.append("<li>Posibilidad de oferta Express, lista el mismo día</li>")
    ev, evento = datos["evento"], ""
    if ev:
        cab = [esc(t) for t in (ev.get("titulo"), ev.get("fecha")) if t and t.strip()]
        evento = (f'<b class="n">{cab[0]}</b>' + (f" · {cab[1]}" if cab[1:] else "")) if cab else ""
        if ev.get("texto", "").strip():
            evento += ("<br>" if evento else "") + esc(ev["texto"])
        evento = f'<p class="aviso-evento">{evento}</p>'
    cinta = "".join(f"<span>{esc(m)}</span>" for m in n["cintillo"] or [])
    return {"CINTA": f"<div>{cinta}</div>" if cinta else "", "LEMA": esc(n["lema"]), "DATOS-PORTADA": "".join(puntos),
            "EVENTO": evento, "CHIPS": "".join(chips), "CATALOGO": "".join(secciones),
            "DATOS-NEGOCIO": datos_negocio(datos)}


def datos_negocio(datos):
    """Datos estructurados (schema.org) del negocio y sus productos para los buscadores. Sin la dirección
    exacta (solo va en el vale) ni la nota de las reseñas (Google no admite las que publica el propio negocio)."""
    n, url = datos["negocio"], datos["url"]
    catalogo = []
    for c in datos["categorias"]:
        ofertas = []
        for p in datos["productos"]:
            if p["cat"] != c["id"] or c.get("oculta") or c["id"] == "posters-xl":
                continue
            minimo = min(v["cup"] for v in p["v"])
            precio = ({"price": minimo, "priceCurrency": "CUP"} if len(p["v"]) == 1 else
                      {"priceSpecification": {"@type": "PriceSpecification", "minPrice": minimo, "priceCurrency": "CUP"}})
            ofertas.append({"@type": "Offer", **precio,
                            "availability": "https://schema.org/" + ("OutOfStock" if p.get("agotado") else "InStock"),
                            "itemOffered": {"@type": "Product", "name": p["nombre"], "description": p["desc"],
                                            "image": f'{url}img/{p["foto"]}.webp'}})
        if ofertas:
            catalogo.append({"@type": "OfferCatalog", "name": c["nombre"], "itemListElement": ofertas})
    localidad, _, region = n["lugar"].partition(", ")
    j = {"@context": "https://schema.org", "@type": "Store", "@id": url + "#negocio", "name": n["submarca"], "url": url,
         "description": n["lema"], "image": url + "portada.jpg", "telephone": "+" + n["whatsapp"], "email": n["email"],
         "address": {"@type": "PostalAddress", "addressLocality": localidad, "addressRegion": region, "addressCountry": "CU"},
         "areaServed": "La Habana", "sameAs": ["https://www.instagram.com/" + n["instagram"]],
         "parentOrganization": {"@type": "Organization", "name": n["nombre"], "url": "https://merakidesigns-cu.github.io/"},
         "hasOfferCatalog": {"@type": "OfferCatalog", "name": "Catálogo de " + n["submarca"], "itemListElement": catalogo}}
    texto = json.dumps(j, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")
    return f'<script type="application/ld+json">{texto}</script>'


def leer_paginas():
    return json.loads((DATOS / "paginas.json").read_text(encoding="utf-8"))["paginas"]


def enlaces_paginas(paginas, raiz, titulo):
    return (f'<section class="seccion" id="mas-paginas"><header><div><h2>{titulo}</h2></div></header><ul class="enlaces-paginas">'
            + "".join(f'<li><a href="{raiz}{p["url"]}/">{esc(p["nombre"])}</a></li>' for p in paginas) + "</ul></section>")


def pagina_producto(pag, paginas, datos, plantilla, url):
    """HTML de una familia de productos (datos/paginas.json). No lleva JavaScript: cada opción enlaza a su ficha
    del catálogo, donde se hace el pedido. Los productos con fecha («hasta») no salen, porque esta página
    solo se rehace al publicar o cada lunes. None si la familia no tiene productos."""
    ps = [p for p in datos["productos"] if p["cat"] == pag["categoria"] and not p.get("hasta") and not p.get("agotado")]
    if not ps:
        return None
    n = datos["negocio"]
    carpeta = "../img/mini/" if datos["miniaturas"] else "../img/"
    if pag["categoria"] == "posters-xl":   # muchos y con un solo precio: rejilla de tarjetas, como en el catálogo
        productos = '<div class="rejilla posters-pagina">' + "".join(
            f'<a class="tarjeta" href="../#{esc(p["id"])}"><div class="marco"><img class="foto" src="{carpeta}{esc(p["foto"])}.webp" '
            f'alt="Póster XL de {esc(p["nombre"])}" loading="lazy" decoding="async" width="213" height="320"></div><div class="info">'
            f'<h3>{esc(p["nombre"])}</h3><div class="precio"><b>{p["v"][0]["cup"]} CUP</b>'
            + (f'<s>{p["v"][0]["antes"]} CUP</s>' if p["v"][0].get("antes") else "") + "</div></div></a>" for p in ps) + "</div>"
    else:
        fichas = []
        for p in ps:
            opciones = "".join(
                f'<li><a href="../#{esc(p["id"])}/{i}"><span>{esc(v["n"] or "Pedir")}</span><b>'
                + (f'<s>{v["antes"]}</s>' if v.get("antes") else "") + f'{v["cup"]} CUP</b></a></li>' for i, v in enumerate(p["v"]))
            fichas.append(f'<article class="ficha-pagina"><img src="{carpeta}{esc(p.get("lista") or p["foto"])}.webp" alt="Foto de {esc(p["nombre"])}" '
                          f'loading="lazy" decoding="async" width="320" height="320"><div><h3>{esc(p["nombre"])}</h3><p>{esc(p["desc"])}</p></div>'
                          f'<ul class="precios-pagina">{opciones}</ul></article>')
        productos = f'<div class="fichas">{"".join(fichas)}</div>'

    lugar = n["lugar"].split(",")[0]
    express = any(v.get("ex") for p in ps for v in p["v"])
    puntos = [f'Desde {min(v["cup"] for p in ps for v in p["v"])} CUP'] + (["Domicilio en La Habana"] if n["domicilio"] else []) \
        + ([f"Recogida en {lugar}"] if n["recogida"] else []) + (["Opción Express el mismo día"] if all(p["v"][0].get("ex") for p in ps) else ["Express en algunos productos"] if express else [])
    entrega = " ".join((["A domicilio en La Habana (el envío se cobra aparte)."] if n["domicilio"] else [])
                       + ([f"Recogida en {lugar}, sin coste."] if n["recogida"] else []))
    listo = pag["categoria"] == "posters-xl"
    pasos = [("Elige y añade al pedido", "Toca el producto que quieras y añádelo en el catálogo."),
             ("Envía el pedido por WhatsApp", "El mensaje sale ya escrito desde la web."),
             ("Recíbelo", entrega)] if listo else \
            [("Elige y añade al pedido", "Toca la opción que quieras y complétala en el catálogo."),
             ("Envía el pedido por WhatsApp", "El mensaje sale ya escrito. Después nos mandas tus fotos o imágenes, si hacen falta."),
             ("Aprueba la vista previa", "Te la enviamos antes de imprimir. Al aprobarla pagas la mitad por transferencia."),
             ("Recíbelo y paga el resto", entrega)]
    foto = ""
    ruta = WEB / "img" / "portada" / f'{pag["foto"]}.webp'
    if pag.get("foto") and ruta.exists():
        try:
            from PIL import Image
            with Image.open(ruta) as im:
                foto = f'<img class="pagina-foto" src="../img/portada/{pag["foto"]}.webp" alt="{esc(pag["nombre"])}" width="{im.size[0]}" height="{im.size[1]}" fetchpriority="high">'
        except ImportError:
            pass
    esquema = {"@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [
        {"@type": "ListItem", "position": 1, "name": "Catálogo", "item": url},
        {"@type": "ListItem", "position": 2, "name": pag["nombre"], "item": f'{url}{pag["url"]}/'}]}
    wa = n["whatsapp"]
    huecos = {
        "titulo": esc(pag["titulo"]), "descripcion": esc(pag["descripcion"]), "url": pag["url"],
        "h1": f'{esc(pag["h1"][0])} <span class="n">{esc(pag["h1"][1])}</span>', "intro": esc(pag["intro"]), "foto": foto,
        "datos": "".join(f"<li>{esc(t)}</li>" for t in puntos), "productos": productos,
        "pasos": "".join(f"<li><b>{esc(a)}</b><span>{esc(b)}</span></li>" for a, b in pasos),
        "preguntas": "".join(f"<details><summary>{esc(q[0])}</summary><p>{esc(q[1])}"
                             + (f' <a href="../#{esc(q[2])}">Ver en el catálogo</a>' if len(q) > 2 else "") + "</p></details>" for q in pag["preguntas"]),
        "otras": enlaces_paginas([p for p in paginas if p is not pag], "../", 'También <span class="n">imprimimos</span>'),
        "pie": f'<div class="envoltura"><h2><img src="../logos/meraki-horizontal-hueso.svg" alt="Meraki Designs" width="163" height="64" loading="lazy"></h2><ul>'
               f'<li>WhatsApp: <a href="https://api.whatsapp.com/send?phone={wa}">+{re.sub("^53", "53 ", wa)}</a></li>'
               f'<li>Instagram: <a href="https://instagram.com/{esc(n["instagram"])}">@{esc(n["instagram"])}</a></li>'
               f'<li>{esc(n["lugar"])}</li></ul><p><a href="../">Ver todo el catálogo</a></p></div>',
        "esquema": '<script type="application/ld+json">' + json.dumps(esquema, ensure_ascii=False).replace("<", "\\u003c") + "</script>",
    }
    return re.sub(r"\{\{(\w+)\}\}", lambda m: huecos[m.group(1)], plantilla)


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
    politica = ("default-src 'self'; script-src " + (huellas or "'none'") + "; style-src 'self' 'unsafe-inline'; "
                "img-src 'self' data: blob:; font-src 'self'; connect-src " + CONEXIONES.get(salida, "'self'") + "; "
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

    # Ofertas de la portada: el más vendido se guarda en datos/portada.json (solo qué producto es, sin
    # cifras) y se actualiza con --ventas, que pregunta al Apps Script. El resto rota cada semana.
    portada_archivo = DATOS / "portada.json"
    portada = json.loads(portada_archivo.read_text(encoding="utf-8")) if portada_archivo.exists() else {}
    if "--ventas" in sys.argv and c["negocio"].get("tarjeta_api"):
        ranking = mas_vendidos_web(c["negocio"]["tarjeta_api"])
        nuevo = elegir_mas_vendido(c, datos["productos"], ranking, portada.get("mas_vendido"))
        if ranking and not ranking.get("suficiente"):
            print("Más vendido: aún hay pocos pedidos aprobados en 4 semanas; se mantiene el anterior")
        if nuevo != portada.get("mas_vendido"):
            portada = {"mas_vendido": nuevo, "actualizado": datetime.date.today().isoformat()}
            portada_archivo.write_text(json.dumps(portada, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    semana = datetime.date.today().isocalendar()[1]
    datos["portada"] = ofertas_portada(c, datos["productos"], portada.get("mas_vendido"), semana)
    print("Portada (semana %d): %s" % (semana, ", ".join(f'{o["id"]}/{o["vi"]}{" Express" if o["ex"] else ""}'
                                                          for o in datos["portada"])))
    faltan =sorted({p["foto"] for p in datos["productos"]} | {p["lista"] for p in datos["productos"] if p.get("lista")} | {v["foto"] for p in datos["productos"] for v in p["v"] if v.get("foto")}
                    | {k["banner"] for k in datos["categorias"]})
    faltan = [f for f in faltan if not (WEB / "img" / f"{f}.webp").exists()]
    if faltan:
        sys.exit(f"ERROR: faltan fotos en web/img/: {', '.join(faltan)}")

    if SALIDA.exists():
        shutil.rmtree(SALIDA)
    shutil.copytree(WEB, SALIDA, ignore=shutil.ignore_patterns("*.css", "app.js", "diseno.js", "admin.js", "*.plantilla.html"))
    datos["miniaturas"] = miniaturas(posters={t["foto"] for t in c["posters_xl"]["titulos"]})
    datos["grandes"] = grandes()
    datos["galeria"] = galeria_stickers()
    datos["medidas"] = medidas_promos(datos["promociones"])
    paginas_seo = leer_paginas()
    inicial = contenido_inicial({**datos, "url": c["negocio"].get("url", "")})
    inicial["PAGINAS"] = enlaces_paginas([p for p in paginas_seo if any(q["cat"] == p["categoria"] for q in datos["productos"])],
                                         "", 'Qué <span class="n">imprimimos</span>')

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
        base_html = (WEB / plantilla).read_text(encoding="utf-8")
        if salida == "index.html":
            for hueco, contenido in inicial.items():
                base_html = base_html.replace(f"<!--{hueco}-->", contenido)
        texto = incrustar(base_html, css,
                          (WEB / js).read_text(encoding="utf-8"), d).replace("__BASE__", base)
        texto = con_csp(texto.replace("__URL__", c["negocio"].get("url", "")), salida)
        (SALIDA / salida).parent.mkdir(parents=True, exist_ok=True)
        (SALIDA / salida).write_text(texto, encoding="utf-8")
        huella.update(texto.encode("utf-8"))
        print(f"{salida}: {len(texto.encode('utf-8')) // 1024} KB")
    plantilla = (WEB / "pagina.plantilla.html").read_text(encoding="utf-8")
    for pag in paginas_seo:
        texto = pagina_producto(pag, paginas_seo, datos, plantilla, c["negocio"].get("url", ""))
        if not texto:
            print(f'AVISO: {pag["url"]}/ no sale: no hay productos en «{pag["categoria"]}»')
            continue
        salida = f'{pag["url"]}/index.html'
        texto = texto.replace("/*ESTILOS*/", css).replace("__BASE__", base).replace("__URL__", c["negocio"].get("url", ""))
        (SALIDA / pag["url"]).mkdir(parents=True, exist_ok=True)
        (SALIDA / salida).write_text(con_csp(texto, salida), encoding="utf-8")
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
