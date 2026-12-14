#!/usr/bin/env python3
"""Construit les fichiers de bornes de l'appli à partir de la Base nationale IRVE.

Source : « Base Nationale des Points de Recharge pour Véhicules Électriques en France (IRVE) »
publiée par le Point d'accès national (transport.data.gouv.fr) sur data.gouv.fr,
Licence Ouverte. Deux ressources CSV :
  - statique  (schéma etalab/schema-irve-statique)   : une ligne par point de charge (PDC)
  - dynamique (schéma etalab/schema-irve-dynamique)  : état / occupation de chaque PDC

Fichiers produits dans --out :
  stations.json   stations pour la carte : position, puissance, points, réseaux (lu au démarrage)
  details/X_Y.json  nom du lieu, adresse, prises (type, points, kW), 24 h/24, carte bancaire, par tuile de 0,5°
                  (X = floor(lon × 2), Y = floor(lat × 2)) ; colonne « i » = indice de la station dans stations.json.
                  L'appli ne lit que les tuiles des bornes affichées.
  details.json    les mêmes détails pour toutes les stations, dans l'ordre (repli, et anciennes versions de l'appli)
  status.json     disponibilité par indice de station (relue toutes les 2 min par l'appli)
  pdc.json.gz     correspondance PDC -> station (sert au calcul de status.json)
  meta.json       dates de génération, compteurs, URL sources

Usage :
  python3 outils/irve_build.py --out out                # statique si absent ou > 20 h, puis dynamique
  python3 outils/irve_build.py --out out --static       # force la reconstruction statique
  python3 outils/irve_build.py --out out --static-csv a.csv --dynamic-csv b.csv   # fichiers locaux

Uniquement la bibliothèque standard (pas de pip dans le workflow).
"""
import argparse
import csv
import gzip
import hashlib
import io
import json
import math
import shutil
import os
import re
import sys
import urllib.request
from datetime import datetime, timedelta, timezone

DATASET = "685965d0ab901919e14a4a1b"
API = f"https://www.data.gouv.fr/api/1/datasets/{DATASET}/"
UA = {"User-Agent": "alexkiddos-lawatture-irve/1.0 (+https://github.com/alexkiddos/LaWatture)"}

# Un statut plus vieux que ça est considéré comme « pas de données ».
# Beaucoup d'opérateurs n'envoient l'horodatage qu'au changement d'état :
# une borne libre depuis 2 jours reste valable, d'où un seuil large.
MAX_AGE = timedelta(days=7)
# Stations plus proches que ça (mètres) fusionnées en une seule icône.
MERGE_M = 80
STATIC_MAX_AGE = timedelta(hours=20)

csv.field_size_limit(10_000_000)
NOW = datetime.now(timezone.utc)


def log(*a):
    print(*a, file=sys.stderr, flush=True)


# ---------------------------------------------------------------- sources ---

def resources():
    """URL des CSV statique et dynamique du jeu de données (via l'API data.gouv)."""
    with urllib.request.urlopen(urllib.request.Request(API, headers=UA), timeout=60) as r:
        ds = json.load(r)
    found = {}
    for res in ds.get("resources", []):
        schema = ((res.get("schema") or {}).get("name") or "").lower()
        title = (res.get("title") or "").lower()
        fmt = (res.get("format") or "").lower()
        if fmt and fmt != "csv":
            continue
        kind = ("dynamique" if "dynamique" in schema else "statique" if "statique" in schema else
                "dynamique" if "dynamique" in title else "statique" if "statique" in title else None)
        if kind and kind not in found:
            found[kind] = res.get("latest") or res["url"]
    missing = {"statique", "dynamique"} - set(found)
    if missing:
        raise SystemExit(f"Ressource(s) introuvable(s) dans {API} : {missing}. "
                         f"Ressources : {[(r.get('title'), r.get('format')) for r in ds.get('resources', [])]}")
    return found


def open_csv(src):
    """Itérateur de dict sur un CSV local ou distant (lu en flux, séparateur détecté)."""
    if re.match(r"https?://", src):
        raw = urllib.request.urlopen(urllib.request.Request(src, headers=UA), timeout=300)
    else:
        raw = open(src, "rb")
    text = io.TextIOWrapper(raw, encoding="utf-8-sig", errors="replace", newline="")
    head = text.readline()
    delim = ";" if head.count(";") > head.count(",") else ","
    fields = [h.strip().strip('"').lower() for h in next(csv.reader([head], delimiter=delim))]
    return fields, csv.DictReader(text, fieldnames=fields, delimiter=delim)


def need(fields, *names, label):
    for n in names:
        if n in fields:
            return n
    raise SystemExit(f"Colonne {label} introuvable (essayé {names}). Colonnes : {fields}")


def pick(fields, *names):
    return next((n for n in names if n in fields), None)


# ------------------------------------------------------------- statique ----

PLUGS = ["ccs", "t2", "chademo", "ef"]


def truthy(v):
    return (v or "").strip().lower() in ("true", "1", "vrai", "oui", "yes", "t")


def kw_of(v):
    try:
        x = float(str(v).replace(",", "."))
    except ValueError:
        return 0.0
    if x > 1000:          # certains producteurs renseignent des W
        x /= 1000
    return x if 0 < x <= 1000 else 0.0


# Zones où une borne de la base nationale peut se trouver : (lat min, lat max, lon min, lon max).
# Le reste est une erreur de saisie (latitude recopiée en longitude, chiffre manquant, point
# hors de France) : la borne s'afficherait en mer ou à l'étranger.
ZONES = {
    "métropole": (41.3, 51.2, -5.3, 9.7),          # Corse comprise
    "Antilles": (14.3, 18.2, -63.3, -60.7),        # Guadeloupe, Martinique, St-Martin, St-Barth
    "Guyane": (2.0, 6.0, -54.7, -51.5),
    "Réunion": (-21.5, -20.8, 55.1, 56.0),
    "Mayotte": (-13.1, -12.5, 44.9, 45.4),
    "St-Pierre-et-Miquelon": (46.7, 47.2, -56.5, -56.0),
    "Nouvelle-Calédonie": (-23.0, -19.5, 163.5, 168.5),
    "Polynésie": (-28.0, -7.0, -155.0, -134.0),
    "Wallis-et-Futuna": (-14.5, -13.0, -178.5, -176.0),
}
COORD_STATS = {"inversées": 0, "hors zone": 0}


def in_zone(lon, lat):
    return lon != lat and any(a <= lat <= b and c <= lon <= d for a, b, c, d in ZONES.values())


def coords(row, f):
    """(lon, lat) arrondis, ou None. Essaie les colonnes lat/lon puis coordonneesXY, chacune
    telle quelle puis inversée ; on garde la première position située dans une zone française."""
    cands = []
    try:
        cands.append((float(row.get(f["lon"])), float(row.get(f["lat"]))))
    except (TypeError, ValueError, KeyError):
        pass
    nums = re.findall(r"-?\d+(?:\.\d+)?", row.get(f["xy"], "") or "") if f["xy"] else []
    if len(nums) >= 2:
        cands.append((float(nums[0]), float(nums[1])))   # coordonneesXY = [lon, lat]
    if not cands:
        return None
    for lon, lat in cands:
        if in_zone(lon, lat):
            return round(lon, 5), round(lat, 5)
    for lon, lat in cands:
        if in_zone(lat, lon):
            COORD_STATS["inversées"] += 1
            return round(lat, 5), round(lon, 5)
    COORD_STATS["hors zone"] += 1
    return None


def address(s):
    """Adresse sans code postal ni « France », communes en majuscules remises en casse normale :
    « 1 Rue X, 72650, SAINT-SATURNIN » -> « 1 Rue X, Saint-Saturnin »."""
    s = re.sub(r"\s*,?\s*\b(?:F-)?\d{5}\b\s*,?\s*", ", ", s or "")
    s = re.sub(r"(,\s*)?\bFrance\s*$", "", s, flags=re.I)
    s = re.sub(r"\s*,(\s*,)+", ",", s)
    s = re.sub(r"^[\s,]+|[\s,]+$", "", s).replace(" ,", ",")
    parts = [p.strip() for p in s.split(",")]
    parts = [p.title() if len(p) > 3 and p.upper() == p and re.search(r"[A-Z]{3}", p) else p for p in parts]
    return ", ".join(p for p in parts if p)


# ------------------------------------------------------ noms de réseau ----
# Le champ nom_enseigne est saisi librement : numéros (« 603 »), noms de station (« Périers »),
# noms de site (« Avranches - Burger King »). On retient pour chaque station le premier nom
# « connu » parmi : morceaux de l'enseigne, préfixe du nom de station (« IZIVIA FAST - McDonald's
# - Noyon »), nom le plus fréquent du même code opérateur (préfixe FRxxx des identifiants),
# opérateur, aménageur. « Connu » = porté par au moins KNOWN_MIN stations dans toute la base.
# Le code opérateur ne sert que s'il porte un réseau à 60 % ou plus.
KNOWN_MIN = 5
LEGAL = r"\b(gmbh|sas|sasu|sarl|s\.a\.s\.?|sa|ltd|bv|b\.v\.|ag|spa|france|fr)\b\.?"
# Orthographes à unifier (clé normalisée -> nom affiché). Les sous-marques restent distinctes
# (IZIVIA FAST, IZIVIA MAX, Izivia Express… ne sont pas ramenées à « IZIVIA »).
ALIASES = {
    "ionity": "Ionity", "tesla": "Tesla", "teslasupercharger": "Tesla",
    "totalenergieschargerapide": "TotalEnergies", "totalenergies": "TotalEnergies",
    "lidl": "Lidl", "aldi": "Aldi", "fastned": "Fastned", "electra": "Electra",
    "bppulse": "bp pulse", "engievianeo": "ENGIE Vianeo", "powerdot": "Power Dot",
    "freshmile": "Freshmile", "allego": "Allego", "atlante": "Atlante", "driveco": "Driveco",
    "50five": "50five", "50fives": "50five", "izivia": "IZIVIA", "iziviafast": "IZIVIA FAST",
    "iziviamax": "IZIVIA MAX", "iziviaexpress": "Izivia Express", "iziviaimpact": "IZIVIA Impact",
    "leclerc": "E.Leclerc", "eleclerc": "E.Leclerc", "auchan": "Auchan", "systemeu": "Système U",
    "carrefourenergies": "Carrefour Energies", "zunder": "Zunder", "eborn": "eborn",
    "lesmousquetaires": "Les Mousquetaires", "intermarche": "Intermarché",
    "reveo": "Révéo", "reveo2025": "Révéo", "modulo": "Modulo", "moduloenergiesmodulo": "Modulo",
}
POWER_ONLY = re.compile(r"(?i)(?:\s*(?:ac|dc|\d+(?:[.,]\d+)?\s*kw|kw))+\s*")
SPLIT = re.compile(r"\s+[-–—|/]\s+|\s*\|\s*")


def norm(name):
    import unicodedata
    n = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]", "", n)


def clean_net(part):
    """Un morceau de nom -> nom de réseau plausible, ou '' s'il est inutilisable."""
    p = re.sub(r"\s+", " ", part or "").strip(" .,;:-_*\"'")
    if re.match(r"^FR[\*\s]?[A-Z0-9]{3}([\*\s]?[EPS]|\W*$)", p.upper()):     # identifiant d'itinérance / code opérateur
        return ""
    p = re.sub(r"^(r[ée]seau( de recharge)?( de| du| des)?|cpo)\s+", "", p, flags=re.I)
    # coupe au premier identifiant (« 50five-S FR 19B91427 » -> « 50five-S »)
    p = re.split(r"\s(?=\S*\d\S*\d\S*\d)\S{5,}", p)[0]
    p = re.sub(LEGAL, "", p, flags=re.I)
    p = re.sub(r"\s+", " ", p).strip(" .,;:-_*")
    if (len(p) < 2 or not re.search(r"[A-Za-zÀ-ÿ]", p) or re.fullmatch(r"[\d\s#°.-]+", p)
            or re.match(r"^FR[\*\s]?[A-Z0-9]{3}", p) or re.search(r"\b\d{5}\b", p)
            or p.lower() in ("non concerné", "non concerne", "sans enseigne", "na", "n/a", "inconnu")):
        return ""
    return p[:40].strip()


def parts(name):
    return [c for c in (clean_net(x) for x in SPLIT.split(name or "")) if c]


def op_code(*ids):
    for i in ids:
        m = re.match(r"^FR\*?([A-Z0-9]{3})", (i or "").upper())
        if m:
            return "FR" + m.group(1)
    return ""


def resolve_networks(stations):
    """Fixe s['net'] (réseau) et s['site'] (nom du lieu) pour chaque station."""
    count, spelling = {}, {}
    for s in stations.values():
        keys = {norm(c) for c in parts(s["_ens"]) + parts(s["_op"])}
        for c in parts(s["_ens"]) + parts(s["_op"]):
            spelling.setdefault(norm(c), {}).setdefault(c, 0)
            spelling[norm(c)][c] += 1
        for k in keys:
            count[k] = count.get(k, 0) + 1
    known = lambda c: count.get(norm(c), 0) >= KNOWN_MIN or norm(c) in ALIASES
    display = lambda c: ALIASES.get(norm(c)) or max(spelling.get(norm(c), {c: 1}).items(), key=lambda kv: kv[1])[0]

    # 1er passage : noms explicites (enseigne, puis préfixe du nom de station)
    by_code = {}
    for s in stations.values():
        s["net"] = next((display(c) for c in parts(s["_ens"]) + parts(s["_name"])[:1] if known(c)), "")
        if s["net"] and s["_code"]:
            by_code.setdefault(s["_code"], {}).setdefault(s["net"], 0)
            by_code[s["_code"]][s["net"]] += 1
    def dominant(c):
        name, n = max(c.items(), key=lambda kv: kv[1])
        return name if n >= 0.6 * sum(c.values()) else ""
    # 2e passage : nom majoritaire du même code opérateur, puis opérateur, puis aménageur
    stats = {"explicite": 0, "code": 0, "operateur": 0, "amenageur": 0, "inconnu": 0}
    for s in stations.values():
        if s["net"]:
            stats["explicite"] += 1
        elif s["_code"] in by_code and dominant(by_code[s["_code"]]):
            # seulement si le code porte un réseau nettement majoritaire (pas un exploitant
            # technique qui gère des dizaines de réseaux de collectivités)
            s["net"] = dominant(by_code[s["_code"]]); stats["code"] += 1
        elif parts(s["_op"]):
            s["net"] = display(parts(s["_op"])[0]); stats["operateur"] += 1
        elif parts(s["_am"]):
            s["net"] = display(parts(s["_am"])[0]); stats["amenageur"] += 1
        else:
            s["net"] = "Réseau inconnu"; stats["inconnu"] += 1

    # 3e passage : un nom rare qui commence par un réseau connu est ramené à ce réseau
    # (« 50five-S Agen, Av. De L'Atlantique » -> 50five, « Intermarché Aoste » -> Intermarché)
    stats["regroupé"] = 0
    # fréquence = nombre d'emplacements distincts (~1 km) et non d'id_station : certains
    # producteurs mettent un id_station par point de charge, un seul site compterait alors 5 ou plus
    places = {}
    for s in stations.values():
        places.setdefault(s["net"], set()).add((round(s["lat"], 2), round(s["lon"], 2)))
    freq = {n: len(p) for n, p in places.items()}
    remap = {n: "Réseau inconnu" for n in freq if POWER_ONLY.fullmatch(n)}   # « AC 22 kW » : pas un réseau
    common = {norm(n): n for n, k in freq.items() if k >= KNOWN_MIN and n != "Réseau inconnu" and n not in remap}
    for n, k in freq.items():
        if k >= KNOWN_MIN or n == "Réseau inconnu" or n in remap:
            continue
        words = [w for w in (norm(x) for x in re.split(r"[\s,]+", n)) if w]
        for i in range(len(words) - 1, 0, -1):  # préfixe le plus long d'abord, jamais le nom entier
            key = "".join(words[:i])
            hit = ALIASES.get(key) or common.get(key)
            if hit and len(key) >= 3:
                remap[n] = hit
                break
    for s in stations.values():
        if s["net"] in remap:
            s["net"] = remap[s["net"]]; stats["regroupé"] += 1

    for s in stations.values():
        # nom du lieu : le nom de station sans le réseau en tête (« McDonald's - Noyon »)
        segs = [x.strip() for x in SPLIT.split(s["_name"]) if x.strip()]
        while segs and (norm(segs[0]) in (norm(s["net"]), "") or norm(s["net"]).startswith(norm(segs[0]))
                        or norm(segs[0]).startswith(norm(s["net"]))):
            segs.pop(0)
        site = " - ".join(segs)
        bad = (not re.search(r"[A-Za-zÀ-ÿ]{3}", site) or re.match(r"^FR[\*\s]?[A-Z0-9]{3}", site.upper())
               or norm(site) == norm(s["net"]) or norm(site) in norm(s["addr"]))
        s["site"] = "" if bad else site[:60]
        for k in ("_ens", "_op", "_am", "_name", "_code"):
            s.pop(k, None)
    nets = {}
    for s in stations.values():
        nets[s["net"]] = nets.get(s["net"], 0) + 1
    log(f"réseaux : {len(nets)} noms distincts ; origine {stats}")
    log("réseaux les plus fréquents : " + ", ".join(f"{k} ({v})" for k, v in sorted(nets.items(), key=lambda kv: -kv[1])[:40]))
    log("IZIVIA : " + ", ".join(f"{k} ({v})" for k, v in nets.items() if "iziv" in k.lower()))


def clean(s, n=80):
    s = re.sub(r"\s+", " ", (s or "").strip())
    return s[:n]


def build_static(src):
    fields, rows = open_csv(src)
    f = {
        "pdc": need(fields, "id_pdc_itinerance", label="id_pdc_itinerance"),
        "st": pick(fields, "id_station_itinerance"),
        "lat": pick(fields, "consolidated_latitude", "latitude"),
        "lon": pick(fields, "consolidated_longitude", "longitude"),
        "xy": pick(fields, "coordonneesxy", "coordonnees_xy"),
        "kw": need(fields, "puissance_nominale", label="puissance_nominale"),
        "name": pick(fields, "nom_station"),
        "addr": pick(fields, "adresse_station"),
        "ens": pick(fields, "nom_enseigne"),
        "op": pick(fields, "nom_operateur"),
        "am": pick(fields, "nom_amenageur"),
        "city": pick(fields, "consolidated_commune", "commune"),
        # types de prise (un booléen par point de charge), horaires, paiement par carte : fiche borne de l'appli
        "p_ccs": pick(fields, "prise_type_combo_ccs"),
        "p_t2": pick(fields, "prise_type_2"),
        "p_chademo": pick(fields, "prise_type_chademo"),
        "p_ef": pick(fields, "prise_type_ef"),
        "hours": pick(fields, "horaires"),
        "cb": pick(fields, "paiement_cb"),
    }
    if not (f["xy"] or (f["lat"] and f["lon"])):
        raise SystemExit(f"Aucune colonne de coordonnées. Colonnes : {fields}")

    stations, pdc_map, seen = {}, {}, set()
    n_rows = n_bad = 0
    for row in rows:
        n_rows += 1
        xy = coords(row, f)
        pdc = (row.get(f["pdc"]) or "").strip().upper()
        if not xy:
            n_bad += 1
            continue
        sid = (row.get(f["st"]) or "").strip().upper() if f["st"] else ""
        if not sid:
            sid = "XY" + hashlib.md5(f"{xy[0]:.4f},{xy[1]:.4f}".encode()).hexdigest()[:10]
        s = stations.get(sid)
        if s is None:
            g = lambda k: clean(row.get(f[k]) if f[k] else "", 120)
            s = stations[sid] = {"lon": xy[0], "lat": xy[1], "kw": 0.0, "n": 0, "plugs": {}, "h24": False, "cb": False,
                                 "addr": clean(address(g("addr"))),
                                 "_ens": g("ens"), "_op": g("op"), "_am": g("am"), "_name": g("name"),
                                 "_code": op_code(sid, pdc)}
        s["kw"] = max(s["kw"], kw_of(row.get(f["kw"])))
        key = (sid, pdc or n_rows)
        if key not in seen:          # le consolidé peut contenir des doublons de PDC
            seen.add(key)
            s["n"] += 1
            kw = kw_of(row.get(f["kw"]))
            for t in PLUGS:
                if f["p_" + t] and truthy(row.get(f["p_" + t])):
                    n, m = s["plugs"].get(t, (0, 0))
                    s["plugs"][t] = (n + 1, max(m, kw))
        if f["hours"] and "24/7" in (row.get(f["hours"]) or ""):
            s["h24"] = True
        if f["cb"] and truthy(row.get(f["cb"])):
            s["cb"] = True
        if pdc:
            pdc_map[pdc] = sid

    n_ids = len(stations)
    resolve_networks(stations)
    stations, pdc_map = merge_nearby(stations, pdc_map)
    log(f"statique : {n_rows} lignes, {n_bad} sans coordonnées valables "
        f"(dont {COORD_STATS['hors zone']} hors zone ; {COORD_STATS['inversées']} lat/lon inversées corrigées), {n_ids} id_station "
        f"-> {len(stations)} stations après fusion à {MERGE_M} m, {len(pdc_map)} PDC")
    ids = sorted(stations)
    version = hashlib.md5("|".join(ids).encode()).hexdigest()[:12]
    # stations.json ne garde que ce qu'il faut pour la carte (chargé au démarrage) ;
    # nom du lieu et adresse vont dans details.json, chargé à l'ouverture de la liste.
    # Les réseaux sont des indices dans un dictionnaire (« nets »).
    net_names = sorted({n for s in stations.values() for n in s["nets"]})
    net_idx = {n: k for k, n in enumerate(net_names)}
    out = {
        "v": version, "t": NOW.isoformat(timespec="seconds"), "f": 2, "nets": net_names,
        # pas d'identifiant : la position dans la liste sert de clé (status.json, details.json)
        "cols": ["lon", "lat", "kw", "n", "nets"],
        "rows": [[s["lon"], s["lat"], round(s["kw"]), s["n"], [net_idx[n] for n in s["nets"]]]
                 for i in ids for s in [stations[i]]],
    }
    # plugs : [[type, nombre de points, kW max], …] ; h24 : ouvert 24 h/24 ; cb : paiement par carte bancaire
    details = {"v": version, "cols": ["site", "addr", "plugs", "h24", "cb"],
               "rows": [[S["site"], S["addr"], [[t, n, round(m)] for t, (n, m) in sorted(S["plugs"].items(), key=lambda x: PLUGS.index(x[0]))],
                         int(S["h24"]), int(S["cb"])] for i in ids for S in [stations[i]]]}
    pos = {i: k for k, i in enumerate(ids)}
    return out, details, {p: pos[sid] for p, sid in pdc_map.items()}


def merge_nearby(stations, pdc_map):
    """Regroupe les stations à moins de MERGE_M mètres en une seule icône.

    Cas visés : un id_station par point de charge chez certains producteurs, et plusieurs
    opérateurs sur un même parking / une même aire. La station la plus puissante sert d'ancre
    (sa position, son nom, son adresse) ; puissance max, points additionnés, réseaux listés.
    Regroupement glouton autour des ancres : pas de chaîne qui s'étire sur toute une rue.
    """
    cell = 0.001                       # ~110 m en latitude, ~70 m en longitude en France
    k_lon = lambda lat: 111_320 * math.cos(math.radians(lat))
    grid, anchors, remap = {}, {}, {}
    order = sorted(stations, key=lambda i: (-stations[i]["kw"], -stations[i]["n"], i))
    for sid in order:
        s = stations[sid]
        cx, cy = int(s["lon"] // cell), int(s["lat"] // cell)
        best, best_d = None, MERGE_M
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for a in grid.get((cx + dx, cy + dy), ()):
                    A = anchors[a]
                    d = math.hypot((s["lon"] - A["lon"]) * k_lon(s["lat"]), (s["lat"] - A["lat"]) * 110_570)
                    if d <= best_d:
                        best, best_d = a, d
        if best is None:
            anchors[sid] = dict(s, nets=[s["net"]], plugs=dict(s.get("plugs", {})))
            grid.setdefault((cx, cy), []).append(sid)
            remap[sid] = sid
        else:
            A = anchors[best]
            A["kw"] = max(A["kw"], s["kw"])
            A["n"] += s["n"]
            if s["net"] not in A["nets"]:
                A["nets"].append(s["net"])
            for t, (n, m) in s.get("plugs", {}).items():
                n0, m0 = A["plugs"].get(t, (0, 0))
                A["plugs"][t] = (n0 + n, max(m0, m))
            A["h24"] = A["h24"] or s.get("h24", False)
            A["cb"] = A["cb"] or s.get("cb", False)
            A["site"] = A["site"] or s["site"]
            A["addr"] = A["addr"] or s["addr"]
            remap[sid] = best
    for A in anchors.values():
        A.pop("net", None)
    return anchors, {p: remap[s] for p, s in pdc_map.items()}


# ------------------------------------------------------------ dynamique ----

def parse_ts(v):
    v = (v or "").strip()
    if not v:
        return None
    try:
        d = datetime.fromisoformat(v.replace("Z", "+00:00").replace(" ", "T"))
    except ValueError:
        return None
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)


def build_dynamic(src, pdc_map, version):
    fields, rows = open_csv(src)
    f = {
        "pdc": need(fields, "id_pdc_itinerance", label="id_pdc_itinerance"),
        "etat": need(fields, "etat_pdc", label="etat_pdc"),
        "occ": need(fields, "occupation_pdc", label="occupation_pdc"),
        "ts": pick(fields, "horodatage_etat", *[x for x in fields if x.startswith("horodatage")]),
    }
    latest = {}   # pdc -> (ts, libre?) ; on garde la ligne la plus récente
    n_rows = n_unknown_pdc = 0
    for row in rows:
        n_rows += 1
        pdc = (row.get(f["pdc"]) or "").strip().upper()
        if pdc not in pdc_map:
            n_unknown_pdc += 1
            continue
        ts = parse_ts(row.get(f["ts"])) if f["ts"] else None
        if ts is None or NOW - ts > MAX_AGE or ts - NOW > timedelta(hours=1):
            continue
        etat = (row.get(f["etat"]) or "").strip().lower()
        occ = (row.get(f["occ"]) or "").strip().lower()
        if etat == "hors_service":
            free = False
        elif occ == "libre" and etat == "en_service":
            free = True
        elif occ in ("occupe", "occupé", "reserve", "réservé"):
            free = False
        else:
            continue          # inconnu -> pas de donnée
        prev = latest.get(pdc)
        if prev is None or ts > prev[0]:
            latest[pdc] = (ts, free)

    st = {}
    for pdc, (ts, free) in latest.items():
        s = st.setdefault(pdc_map[pdc], [0, 0, 0])
        s[0] += free
        s[1] += 1
        s[2] = max(s[2], int(ts.timestamp() // 60))   # minutes epoch, compact
    log(f"dynamique : {n_rows} lignes, {n_unknown_pdc} PDC absents du statique, "
        f"{len(latest)} PDC avec statut valable, {len(st)} stations")
    # [indice de la station dans stations.json, libres, renseignés, âge du statut en minutes]
    now_min = int(NOW.timestamp() // 60)
    return {"v": version, "t": NOW.isoformat(timespec="seconds"), "f": 2,
            "s": [[k, a, b, max(0, now_min - ts)] for k in sorted(st) for a, b, ts in [st[k]]]}


# ------------------------------------------------------------------ main ---

def write_json(path, obj, gz=False):
    data = json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode()
    tmp = path + ".tmp"
    with (gzip.open(tmp, "wb") if gz else open(tmp, "wb")) as fh:
        fh.write(data)
    os.replace(tmp, path)
    log(f"écrit {path} ({os.path.getsize(path) / 1e6:.2f} Mo)")


def write_detail_tiles(out_dir, stations, details):
    """Découpe details.json en tuiles de 0,5° (même calcul de clé que l'appli : floor(lon × 2)_floor(lat × 2))."""
    tiles = {}
    for k, (st, det) in enumerate(zip(stations["rows"], details["rows"])):
        key = f"{math.floor(st[0] * 2)}_{math.floor(st[1] * 2)}"
        tiles.setdefault(key, []).append([k] + det)
    d = os.path.join(out_dir, "details")
    tmp = d + ".tmp"
    shutil.rmtree(tmp, ignore_errors=True)
    os.makedirs(tmp)
    cols = ["i"] + details["cols"]
    for key, rows in tiles.items():
        with open(os.path.join(tmp, key + ".json"), "wb") as fh:
            fh.write(json.dumps({"v": details["v"], "cols": cols, "rows": rows}, ensure_ascii=False, separators=(",", ":")).encode())
    shutil.rmtree(d, ignore_errors=True)       # les tuiles devenues vides disparaissent
    os.replace(tmp, d)
    log(f"écrit {d}/ ({len(tiles)} tuiles, la plus grosse : {max(len(r) for r in tiles.values())} stations)")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", default="out")
    ap.add_argument("--static", action="store_true", help="forcer la reconstruction statique")
    ap.add_argument("--static-csv")
    ap.add_argument("--dynamic-csv")
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    P = lambda n: os.path.join(a.out, n)

    meta = {}
    if os.path.exists(P("meta.json")):
        meta = json.load(open(P("meta.json")))
    srcs = {} if (a.static_csv and a.dynamic_csv) else resources()
    static_src = a.static_csv or srcs["statique"]
    dyn_src = a.dynamic_csv or srcs["dynamique"]

    last = parse_ts(meta.get("static_at"))
    pm_ok = False
    if os.path.exists(P("pdc.json.gz")):
        with gzip.open(P("pdc.json.gz")) as fh:
            pm_ok = json.load(fh).get("f") == 2       # format courant (indices de stations)
    redo = (a.static or a.static_csv or not pm_ok or not os.path.exists(P("details.json")) or not os.path.isdir(P("details"))
            or not os.path.exists(P("stations.json")) or not last or NOW - last > STATIC_MAX_AGE)
    if redo:
        stations, details, pdc_map = build_static(static_src)
        if len(stations["rows"]) < 10 and not a.static_csv:
            raise SystemExit("Moins de 10 stations : fichier statique suspect, on ne publie pas.")
        write_json(P("stations.json"), stations)
        write_json(P("details.json"), details)
        write_detail_tiles(a.out, stations, details)
        write_json(P("pdc.json.gz"), {"v": stations["v"], "f": 2, "m": pdc_map}, gz=True)
        meta.update(static_at=NOW.isoformat(timespec="seconds"), static_src=static_src,
                    stations=len(stations["rows"]), pdc=len(pdc_map), version=stations["v"])
    with gzip.open(P("pdc.json.gz")) as fh:
        pm = json.load(fh)

    status = build_dynamic(dyn_src, pm["m"], pm["v"])
    write_json(P("status.json"), status)
    meta.update(dyn_at=status["t"], dyn_src=dyn_src, stations_with_status=len(status["s"]),
                stations_free=sum(1 for x in status["s"] if x[1] > 0))
    write_json(P("meta.json"), meta)


if __name__ == "__main__":
    main()
