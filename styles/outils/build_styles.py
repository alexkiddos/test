"""Génère deux styles MapLibre (jour / nuit) pour les tuiles OpenFreeMap,
avec une palette jour et une palette nuit.

Usage : python3 outils/build_styles.py  -> day.json, night.json
"""
import json

OFM = "https://tiles.openfreemap.org"

# Couleurs relevées sur des captures de référence (jour / nuit), puis extrapolées
# pour les zooms rue que les captures ne montrent pas.
# Routes : (couleur zoom faible, couleur zoom fort). En dessous de z13 les
# routes sont de simples traits fins sans bordure.
PALETTES = {
    "day": {
        "name": "Jour (OpenFreeMap)",
        "background": "#d7e7c4",      # terre vert sauge
        "residential": "#eaeaea",
        "residential_op": (0.8, 0.95),
        "urban": "#eaeaea",           # zones urbaines/industrielles gris clair
        "park": "#c6e2b4",
        "wood": "#c4e0b2",
        "grass": "#cfe5bd",
        "farmland": "#dbe9c9",
        "ice": "#ffffff",
        "sand": "#ebeed2",
        "water": "#90d3e8",
        "waterway": "#90d3e8",
        "building": "#dfe3dc",
        "building_outline": "#cfd5cd",
        "aeroway": "#e4e8e2",
        "road_minor": ("#b6c6c6", "#ffffff"),
        "road_sec": ("#a8b8bc", "#ffffff"),
        "road_primary": ("#7f9aa2", "#ffffff"),
        "road_trunk": ("#6f8d96", "#fbfcfc"),
        "road_motorway": ("#5f7f88", "#f4f7f8"),
        "road_case": "#a9b9bb",
        "road_case_major": "#7f9aa2",
        "tunnel_opacity": 0.5,
        "path": "#a9b9b5",
        "rail": "#b0bcbc",
        "boundary": "#7f949a",
        "boundary_state": "#a9bab0",
        "label": "#242424",
        "label_minor": "#404040",
        "label_halo": "rgba(242,242,242,0.9)",
        "water_label": "#3b97b8",
        "water_label_halo": "rgba(160,220,240,0.6)",
        "road_label": "#4c5a5e",
        "shield_bg": "#f13b3b",
        "shield_text": "#ffffff",
        "shield_d_bg": "#fce466",
        "shield_d_text": "#242a2a",
        "shield_e_bg": "#2e8b57",
    },
    "night": {
        "name": "Nuit (OpenFreeMap)",
        "background": "#296868",      # terre bleu-vert
        "residential": "#08504c",
        "residential_op": (0.45, 0.7),
        "urban": "#08504c",           # zones urbaines teal foncé
        "park": "#2c7470",
        "wood": "#2c7874",
        "grass": "#2b6f6c",
        "farmland": "#296868",
        "ice": "#3f7f80",
        "sand": "#33706a",
        "water": "#122041",
        "waterway": "#122041",
        "building": "#1e5655",
        "building_outline": "#184a4a",
        "aeroway": "#1f5c5b",
        "road_minor": ("#4a7279", "#3f6b72"),
        "road_sec": ("#58808a", "#4d7880"),
        "road_primary": ("#8ea3ab", "#6f8f98"),
        "road_trunk": ("#a3b5bc", "#8aa3ab"),
        "road_motorway": ("#b4c3c9", "#a8bac0"),
        "road_case": "#1d5254",
        "road_case_major": "#1d5254",
        "tunnel_opacity": 0.45,
        "path": "#4f7c80",
        "rail": "#4b7478",
        "boundary": "#8fa9ad",
        "boundary_state": "#4f8584",
        "label": "#e6e6e6",
        "label_minor": "#c4c4c4",
        "label_halo": "rgba(48,48,48,0.9)",
        "water_label": "#5d7aa8",
        "water_label_halo": "rgba(18,32,65,0.6)",
        "road_label": "#c0ccd0",
        "shield_bg": "#f13b3b",
        "shield_text": "#ffffff",
        "shield_d_bg": "#fce466",
        "shield_d_text": "#242a2a",
        "shield_e_bg": "#2e8b57",
    },
}

# Sprite des cartouches (outils/make_shields.py). URL absolue pour Maputnik ;
# dans l'appli on peut passer un chemin relatif : python3 outils/build_styles.py ./styles/shields
import sys
SHIELD_SPRITE = (sys.argv[1] if len(sys.argv) > 1 else
                 "https://raw.githubusercontent.com/alexkiddos/LaWatture/main/styles/shields")

SRC = "openmaptiles"
LINE = ["match", ["geometry-type"], ["LineString", "MultiLineString"], True, False]
NAME = ["coalesce", ["get", "name:fr"], ["get", "name"]]
NAME_LOCAL = ["coalesce", ["get", "name"], ["get", "name:latin"]]
FONT_R = ["Noto Sans Regular"]
FONT_B = ["Noto Sans Bold"]
FONT_I = ["Noto Sans Italic"]


def z(*stops, base=1.2):
    """Interpolation exponentielle sur le zoom : z(5, 0, 10, 2, ...)."""
    return ["interpolate", ["exponential", base], ["zoom"], *stops]


def cls(*values):
    return ["match", ["get", "class"], list(values), True, False]


# Largeurs : traits fins jusqu'à z12 (look épuré), puis routes "pleines"
# avec bordure à partir de z13.
CASE_MZ = 12.5
ROADS = [
    # id, classes, palette key, case key, minzoom, width, case_width
    ("minor", ["minor"], "road_minor", "road_case", 11,
     z(11, 0.4, 13, 1, 14, 2.5, 16, 6, 20, 22), z(12.5, 1.5, 14, 4, 16, 8, 20, 25)),
    ("secondary", ["secondary", "tertiary"], "road_sec", "road_case", 8,
     z(8, 0.4, 11, 0.8, 13, 1.8, 14, 4, 16, 8, 20, 26), z(12.5, 2.6, 14, 6, 16, 10.5, 20, 30)),
    ("primary", ["primary"], "road_primary", "road_case_major", 6,
     z(6, 0.5, 10, 1, 12, 1.6, 13, 2.8, 14, 5, 16, 10, 20, 30), z(12.5, 3.6, 14, 7, 16, 13, 20, 34)),
    ("trunk", ["trunk"], "road_trunk", "road_case_major", 5,
     z(5, 0.5, 9, 1, 12, 1.8, 13, 3.4, 14, 6, 16, 11, 20, 32), z(12.5, 4.4, 14, 8, 16, 14, 20, 36)),
    ("motorway", ["motorway"], "road_motorway", "road_case_major", 4,
     z(4, 0.6, 8, 1.1, 11, 1.7, 12, 2.4, 13, 4, 14, 7, 16, 12, 20, 34), z(12.5, 5, 14, 9.5, 16, 15, 20, 38)),
]


# --- Variante « carto » : tracé des routes d'openstreetmap-carto-de --------
# Couleurs de style/road-colors-german.mss (https://github.com/giggls/openstreetmap-carto-de) :
# autoroutes orange, nationales/primaires roses, secondaires pêche,
# tertiaires jaune pâle, rues blanches, toutes avec liseré plus foncé.
# La nuit n'existe pas dans carto-de : mêmes teintes, assombries pour le fond nuit.
CARTO = {
    "day": {
        "name": "Jour carto (OpenFreeMap)",
        "road_motorway": ("#eb7d54", "#eb7d54"), "case_motorway": "#b95331",
        "road_trunk": ("#e892a2", "#e892a2"), "case_trunk": "#dc2a67",
        "road_primary": ("#e892a2", "#e892a2"), "case_primary": "#dc2a67",
        "road_sec": ("#fcd6a4", "#fcd6a4"), "case_sec": "#a06b00",
        "road_ter": ("#f7fabf", "#f7fabf"), "case_ter": "#707d05",
        "road_minor": ("#ffffff", "#ffffff"), "case_minor": "#bbbbbb",
        "road_case": "#bbbbbb",
        "path_track": "#996600", "path_foot": "#efa9a9", "path_cycle": "#9400d3",
        # bande centrale (::overlay de roads.mss) : jaune sur autoroutes, blanche sur voies rapides
        "overlay_motorway": "#f6e856", "overlay_trunk": "#f6f6f6",
    },
    "night": {
        "name": "Nuit carto (OpenFreeMap)",
        "road_motorway": ("#c8653f", "#c8653f"), "case_motorway": "#5e2412",
        "road_trunk": ("#b9707f", "#b9707f"), "case_trunk": "#5e1a30",
        "road_primary": ("#b9707f", "#b9707f"), "case_primary": "#5e1a30",
        "road_sec": ("#b8996c", "#b8996c"), "case_sec": "#4a3300",
        "road_ter": ("#a9ab7c", "#a9ab7c"), "case_ter": "#373d05",
        "road_minor": ("#5b8288", "#6a9096"), "case_minor": "#1d4a4c",
        "road_case": "#1d4a4c",
        "path_track": "#8a6a3a", "path_foot": "#a5787a", "path_cycle": "#9a6fc4",
        "overlay_motorway": "#d9c64e", "overlay_trunk": "#d6dcdd",
    },
}

CARTO_ROADS = [
    # id, classes, fill key, case key, minzoom fill, minzoom casing, width, case_width
    ("minor", ["minor"], "road_minor", "case_minor", 12, 13,
     z(12, 0.5, 13, 1.5, 14, 3, 16, 7, 20, 24), z(13, 2.5, 14, 4.2, 16, 8.6, 20, 27)),
    ("tertiary", ["tertiary"], "road_ter", "case_ter", 10, 11,
     z(10, 0.8, 12, 2, 14, 5, 16, 10, 20, 28), z(11, 2.2, 12, 3.2, 14, 6.6, 16, 12, 20, 31)),
    ("secondary", ["secondary"], "road_sec", "case_sec", 8, 9,
     z(8, 0.8, 10, 1.6, 12, 3, 14, 6, 16, 11, 20, 30), z(9, 2, 10, 2.8, 12, 4.4, 14, 7.8, 16, 13, 20, 33)),
    ("primary", ["primary"], "road_primary", "case_primary", 6, 8,
     z(6, 0.8, 8, 1.4, 10, 2.2, 12, 3.6, 14, 7, 16, 12, 20, 32), z(8, 2.4, 10, 3.4, 12, 5, 14, 8.8, 16, 14, 20, 35)),
    ("trunk", ["trunk"], "road_trunk", "case_trunk", 5, 8,
     z(5, 0.8, 8, 1.6, 10, 2.6, 12, 4, 14, 7.5, 16, 13, 20, 34), z(8, 2.6, 10, 3.8, 12, 5.4, 14, 9.4, 16, 15, 20, 37)),
    ("motorway", ["motorway"], "road_motorway", "case_motorway", 4, 7,
     z(4, 0.9, 7, 1.6, 10, 2.8, 12, 4.4, 14, 8, 16, 14, 20, 36), z(7, 2.6, 10, 4, 12, 5.8, 14, 10, 16, 16, 20, 39)),
]


def ramp(pair):
    lo, hi = pair
    return ["interpolate", ["linear"], ["zoom"], 12, lo, 14, hi]


def build(mode, variant=None):
    c = dict(PALETTES[mode])
    carto = variant == "carto"
    if carto:
        c.update(CARTO[mode])
        roads = CARTO_ROADS
    else:
        roads = [(rid, classes, fill, case, mz, CASE_MZ, w, cw)
                 for rid, classes, fill, case, mz, w, cw in ROADS]
    L = []

    def add(layer):
        layer.setdefault("source", SRC)
        L.append(layer)

    # --- Fond -----------------------------------------------------------
    L.append({"id": "background", "type": "background",
              "paint": {"background-color": c["background"]}})

    # --- Occupation du sol ---------------------------------------------
    add({"id": "landuse_residential", "type": "fill", "source-layer": "landuse",
         "filter": cls("residential", "suburb", "neighbourhood"),
         "paint": {"fill-color": c["residential"], "fill-opacity": z(8, c["residential_op"][0], 11, c["residential_op"][1], 13, 1, base=1)}})
    add({"id": "landuse_industrial", "type": "fill", "source-layer": "landuse", "minzoom": 9,
         "filter": cls("industrial", "commercial", "retail", "railway"),
         "paint": {"fill-color": c["urban"]}})
    add({"id": "landcover_farmland", "type": "fill", "source-layer": "landcover",
         "filter": cls("farmland"), "paint": {"fill-color": c["farmland"]}})
    add({"id": "landcover_grass", "type": "fill", "source-layer": "landcover",
         "filter": cls("grass"), "paint": {"fill-color": c["grass"], "fill-opacity": 0.8}})
    add({"id": "landcover_wood", "type": "fill", "source-layer": "landcover",
         "filter": cls("wood", "forest"),
         "paint": {"fill-color": c["wood"], "fill-antialias": False,
                   "fill-opacity": z(0, 0.6, 8, 0.9, base=1)}})
    add({"id": "landcover_sand", "type": "fill", "source-layer": "landcover",
         "filter": cls("sand"), "paint": {"fill-color": c["sand"]}})
    add({"id": "landcover_ice", "type": "fill", "source-layer": "landcover",
         "filter": cls("ice"), "paint": {"fill-color": c["ice"], "fill-opacity": 0.8}})
    add({"id": "park", "type": "fill", "source-layer": "park",
         "paint": {"fill-color": c["park"], "fill-opacity": z(6, 0.5, 12, 1, base=1)}})

    # --- Eau --------------------------------------------------------------
    add({"id": "waterway", "type": "line", "source-layer": "waterway", "minzoom": 11,
         "filter": ["!=", ["get", "brunnel"], "tunnel"],
         "layout": {"line-cap": "round"},
         "paint": {"line-color": c["waterway"],
                   "line-width": z(11, 0.5, 13, 1, 14, 2, 20, 8, base=1.3)}})
    add({"id": "water", "type": "fill", "source-layer": "water",
         "filter": ["!=", ["get", "brunnel"], "tunnel"],
         "paint": {"fill-color": c["water"]}})

    # --- Aéroports -------------------------------------------------------
    add({"id": "aeroway_area", "type": "fill", "source-layer": "aeroway", "minzoom": 10,
         "filter": ["match", ["geometry-type"], ["Polygon", "MultiPolygon"], True, False],
         "paint": {"fill-color": c["aeroway"]}})
    add({"id": "aeroway_runway", "type": "line", "source-layer": "aeroway", "minzoom": 10,
         "filter": ["all", LINE, cls("runway", "taxiway")],
         "paint": {"line-color": c["road_sec"][1], "line-width": z(10, 1, 14, 8, 18, 60, base=1.5)}})

    # --- Bâtiments --------------------------------------------------------
    add({"id": "building", "type": "fill", "source-layer": "building", "minzoom": 14,
         "paint": {"fill-color": c["building"], "fill-outline-color": c["building_outline"],
                   "fill-opacity": z(14, 0, 15, 1, base=1)}})

    # --- Routes : tunnels, sol, ponts -------------------------------------
    def road_layers(brunnel):
        if brunnel == "tunnel":
            bfilter = ["==", ["get", "brunnel"], "tunnel"]
        elif brunnel == "bridge":
            bfilter = ["==", ["get", "brunnel"], "bridge"]
        else:
            bfilter = ["match", ["get", "brunnel"], ["bridge", "tunnel"], False, True]
        op = c["tunnel_opacity"] if brunnel == "tunnel" else 1
        prefix = {"tunnel": "tunnel_", "bridge": "bridge_", None: "road_"}[brunnel]

        # chemins / service
        if carto:
            path_color = ["case", ["==", ["get", "class"], "track"], c["path_track"],
                          ["match", ["get", "subclass"], ["cycleway"], c["path_cycle"],
                           c["path_foot"]]]
        else:
            path_color = c["path"]
        add({"id": f"{prefix}path", "type": "line", "source-layer": "transportation",
             "minzoom": 14,
             "filter": ["all", LINE, bfilter, cls("path", "track")],
             "layout": {"line-cap": "round", "line-join": "round"},
             "paint": {"line-color": path_color, "line-opacity": op,
                       "line-dasharray": [1.5, 1.5],
                       "line-width": z(14, 0.6, 18, 2.5, base=1.2)}})
        add({"id": f"{prefix}service_casing", "type": "line", "source-layer": "transportation",
             "minzoom": 14, "filter": ["all", LINE, bfilter, cls("service")],
             "layout": {"line-cap": "round", "line-join": "round"},
             "paint": {"line-color": c["road_case"], "line-opacity": op,
                       "line-width": z(14, 1.5, 16, 4, 20, 14)}})

        # casings (du plus petit au plus gros)
        for rid, classes, fill, case, mz, cmz, w, cw in roads:
            add({"id": f"{prefix}{rid}_casing", "type": "line", "source-layer": "transportation",
                 "minzoom": cmz,
                 "filter": ["all", LINE, bfilter, cls(*classes)],
                 "layout": {"line-cap": "butt" if brunnel else "round", "line-join": "round"},
                 "paint": {"line-color": c[case], "line-opacity": op, "line-width": cw,
                           **({"line-dasharray": [0.6, 0.4]} if brunnel == "tunnel" else {})}})

        add({"id": f"{prefix}service", "type": "line", "source-layer": "transportation",
             "minzoom": 14, "filter": ["all", LINE, bfilter, cls("service")],
             "layout": {"line-cap": "round", "line-join": "round"},
             "paint": {"line-color": c["road_minor"][1], "line-opacity": op,
                       "line-width": z(14, 0.8, 16, 2.5, 20, 11)}})

        for rid, classes, fill, case, mz, cmz, w, cw in roads:
            color = ramp(c[fill])
            add({"id": f"{prefix}{rid}", "type": "line", "source-layer": "transportation",
                 "minzoom": mz, "filter": ["all", LINE, bfilter, cls(*classes)],
                 "layout": {"line-cap": "round", "line-join": "round"},
                 "paint": {"line-color": color, "line-opacity": op, "line-width": w}})

        # Bande centrale des autoroutes (jaune) et voies rapides (blanche), hors bretelles,
        # comme le ::overlay d'openstreetmap-carto-de
        if carto:
            for rid, key, mz in (("trunk", "overlay_trunk", 9), ("motorway", "overlay_motorway", 9)):
                add({"id": f"{prefix}{rid}_overlay", "type": "line", "source-layer": "transportation",
                     "minzoom": mz,
                     "filter": ["all", LINE, bfilter, cls(rid), ["!=", ["get", "ramp"], 1]],
                     "layout": {"line-cap": "round", "line-join": "round"},
                     "paint": {"line-color": c[key], "line-opacity": op,
                               "line-width": z(9, 0.7, 11, 1, 13, 1.4, 14, 2, 16, 3.6, 20, 9)}})

        # rail
        if brunnel != "tunnel":
            add({"id": f"{prefix}rail", "type": "line", "source-layer": "transportation",
                 "minzoom": 11, "filter": ["all", LINE, bfilter, cls("rail", "transit")],
                 "paint": {"line-color": c["rail"],
                           "line-width": z(11, 0.6, 14, 1.2, 20, 3, base=1.4)}})
            add({"id": f"{prefix}rail_hatching", "type": "line", "source-layer": "transportation",
                 "minzoom": 14, "filter": ["all", LINE, bfilter, cls("rail")],
                 "paint": {"line-color": c["rail"], "line-dasharray": [0.2, 8],
                           "line-width": z(14, 3, 20, 8, base=1.4)}})

    road_layers("tunnel")
    road_layers(None)
    road_layers("bridge")

    # --- Frontières -------------------------------------------------------
    add({"id": "boundary_state", "type": "line", "source-layer": "boundary", "minzoom": 3,
         "filter": ["all", ["==", ["get", "admin_level"], 4], ["!=", ["get", "maritime"], 1]],
         "layout": {"line-join": "round"},
         "paint": {"line-color": c["boundary_state"], "line-dasharray": [2, 2],
                   "line-width": z(3, 0.5, 10, 1.4, base=1)}})
    add({"id": "boundary_country", "type": "line", "source-layer": "boundary",
         "filter": ["all", ["==", ["get", "admin_level"], 2], ["!=", ["get", "maritime"], 1]],
         "layout": {"line-cap": "round", "line-join": "round"},
         "paint": {"line-color": c["boundary"],
                   "line-width": z(0, 0.6, 4, 1.2, 10, 2.5, base=1)}})

    # --- Labels -----------------------------------------------------------
    halo = {"text-halo-color": c["label_halo"], "text-halo-width": 1.4, "text-halo-blur": 0.5}

    add({"id": "waterway_label", "type": "symbol", "source-layer": "waterway", "minzoom": 12,
         "filter": ["all", LINE, ["has", "name"]],
         "layout": {"symbol-placement": "line", "text-field": NAME_LOCAL, "text-font": FONT_I,
                    "text-size": 11, "text-letter-spacing": 0.1},
         "paint": {"text-color": c["water_label"], "text-halo-color": c["water_label_halo"],
                   "text-halo-width": 1.2}})
    add({"id": "water_name", "type": "symbol", "source-layer": "water_name",
         "filter": ["match", ["geometry-type"], ["Point", "MultiPoint"], True, False],
         "layout": {"text-field": NAME, "text-font": FONT_I, "text-max-width": 6,
                    "text-size": z(0, 10, 6, 13, 12, 14, base=1), "text-letter-spacing": 0.15},
         "paint": {"text-color": c["water_label"], "text-halo-color": c["water_label_halo"],
                   "text-halo-width": 1.2}})

    add({"id": "road_label_minor", "type": "symbol", "source-layer": "transportation_name",
         "minzoom": 14.5, "filter": cls("minor", "service"),
         "layout": {"symbol-placement": "line", "text-field": NAME_LOCAL, "text-font": FONT_R,
                    "text-size": z(14, 10, 18, 13, base=1), "text-rotation-alignment": "map"},
         "paint": {"text-color": c["road_label"], **halo}})
    add({"id": "road_label_major", "type": "symbol", "source-layer": "transportation_name",
         "minzoom": 12.5, "filter": cls("primary", "secondary", "tertiary", "trunk"),
         "layout": {"symbol-placement": "line", "text-field": NAME_LOCAL, "text-font": FONT_R,
                    "text-size": z(12, 10.5, 18, 14, base=1), "text-rotation-alignment": "map"},
         "paint": {"text-color": c["road_label"], **halo}})
    # Cartouches de numéros de route, codes couleur français :
    # A/N (autoroutes, nationales) rouge, D (départementales) jaune,
    # E (européennes) vert. Le sprite OpenFreeMap n'a pas de cartouche
    # colorée : on la simule avec un halo épais autour d'un texte gras.
    ref = ["to-string", ["get", "ref"]]
    ref0 = ["case", [">=", ["index-of", ";", ref], 0],
            ["slice", ref, 0, ["index-of", ";", ref]], ref]
    # espace fine à la place de l'espace normale : évite une fente dans la pastille
    sp = ["index-of", " ", ref0]
    ref1 = ["case", [">=", sp, 0],
            ["concat", ["slice", ref0, 0, sp], "\u2009", ["slice", ref0, ["+", sp, 1]]], ref0]
    first = ["upcase", ["slice", ref, 0, 1]]
    shield_bg = ["match", first, "D", c["shield_d_bg"], "E", c["shield_e_bg"], c["shield_bg"]]
    shield_fg = ["match", first, "D", c["shield_d_text"], c["shield_text"]]
    shield_icon = ["match", first, "D", "shields:shield-yellow", "E", "shields:shield-green",
                   "shields:shield-red"]
    for sid, classes, mz, spacing in (
            ("road_ref_major", ["motorway", "trunk"], 6, 450),
            ("road_ref_primary", ["primary"], 8, 400),
            ("road_ref_secondary", ["secondary", "tertiary"], 9.5, 350)):
        add({"id": sid, "type": "symbol", "source-layer": "transportation_name",
             "minzoom": mz,
             "filter": ["all", LINE, ["has", "ref"], ["<=", ["get", "ref_length"], 6],
                        cls(*classes)],
             "layout": {"symbol-placement": "line", "symbol-spacing": spacing,
                        "text-field": ref1, "text-font": FONT_B,
                        "text-size": z(8, 11, 14, 12.5, base=1),
                        "text-rotation-alignment": "viewport",
                        "icon-image": shield_icon, "icon-rotation-alignment": "viewport",
                        "icon-text-fit": "both", "icon-text-fit-padding": [1, 3, 1, 3],
                        "text-padding": 4},
             "paint": {"text-color": shield_fg}})

    add({"id": "poi_major", "type": "symbol", "source-layer": "poi", "minzoom": 15,
         "filter": ["all", ["<", ["get", "rank"], 10], ["has", "name"]],
         "layout": {"text-field": NAME_LOCAL, "text-font": FONT_R, "text-size": 11,
                    "text-max-width": 8},
         "paint": {"text-color": c["label_minor"], **halo}})

    add({"id": "place_minor", "type": "symbol", "source-layer": "place", "minzoom": 12,
         "filter": cls("hamlet", "suburb", "neighbourhood", "quarter", "isolated_dwelling", "locality"),
         "layout": {"text-field": NAME_LOCAL, "text-font": FONT_R, "text-max-width": 8,
                    "text-size": z(12, 10, 16, 13, base=1),
                    "text-transform": ["step", ["zoom"], "none", 13, "uppercase"],
                    "text-letter-spacing": 0.08},
         "paint": {"text-color": c["label_minor"], **halo}})
    add({"id": "place_village", "type": "symbol", "source-layer": "place", "minzoom": 8.5,
         "filter": cls("village"),
         "layout": {"text-field": NAME_LOCAL, "text-font": FONT_R, "text-max-width": 8,
                    "text-size": z(9, 11.5, 12, 13.5, 14, 15, base=1)},
         "paint": {"text-color": c["label"], **halo}})
    add({"id": "place_town", "type": "symbol", "source-layer": "place", "minzoom": 6,
         "filter": cls("town"),
         "layout": {"text-field": NAME_LOCAL, "text-font": FONT_R, "text-max-width": 8,
                    "text-size": z(6, 12, 10, 15, 12, 17, base=1)},
         "paint": {"text-color": c["label"], **halo}})
    add({"id": "place_city", "type": "symbol", "source-layer": "place", "minzoom": 4,
         "filter": ["all", cls("city"), [">", ["coalesce", ["get", "rank"], 99], 0]],
         "layout": {"text-field": NAME_LOCAL, "text-font": FONT_R, "text-max-width": 8,
                    "text-size": z(4, 12, 8, 16, 10, 18.5, 12, 21, base=1),
                    "symbol-sort-key": ["coalesce", ["get", "rank"], 99]},
         "paint": {"text-color": c["label"], **halo}})
    add({"id": "place_country", "type": "symbol", "source-layer": "place", "maxzoom": 8,
         "filter": ["all", cls("country"), ["has", "iso_a2"]],
         "layout": {"text-field": NAME_LOCAL, "text-font": FONT_R, "text-max-width": 7,
                    "text-size": ["interpolate", ["linear"], ["zoom"], 1, 10, 4, 12, 7, 14]},
         "paint": {"text-color": c["label"], **halo}})

    return {
        "version": 8,
        "name": c["name"],
        "metadata": {"maputnik:renderer": "mlgljs",
                     "mode": mode, "variant": variant or "base"},
        "center": [-0.3, 49.14],
        "zoom": 9.71,
        "sources": {SRC: {"type": "vector", "url": f"{OFM}/planet"}},
        "sprite": [{"id": "default", "url": f"{OFM}/sprites/ofm_f384/ofm"},
                   {"id": "shields", "url": SHIELD_SPRITE}],
        "glyphs": f"{OFM}/fonts/{{fontstack}}/{{range}}.pbf",
        "layers": L,
    }


if __name__ == "__main__":
    for variant, suffix in ((None, ""), ("carto", "-carto")):
        for mode in PALETTES:
            style = build(mode, variant)
            with open(f"{mode}{suffix}.json", "w") as f:
                json.dump(style, f, indent=2, ensure_ascii=False)
            print("ok", f"{mode}{suffix}.json", len(style["layers"]), "layers")
