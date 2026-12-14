#!/usr/bin/env python3
"""Contrôles de cohérence d'une fiche : ils signalent, ils ne corrigent jamais.

Deux sources d'erreur reviennent :
- une puissance et une vitesse lues à deux endroits de l'article, pour deux versions différentes ;
- une production lue dans la liste EPA, qui ne commence qu'en 1984 et ne raconte pas l'histoire du modèle.
Un champ corrigé par l'admin (overrides) n'est plus signalé : il a été vu.
"""
from __future__ import annotations

import re

import infobox

EPA_FIRST_YEARS = (1984, 1985, 1986)


def _speed(text: str):
    value = infobox._number_before(text or "", r"km/h|mph")
    if value is None:
        return None
    return value * 1.60934 if re.search(r"mph", text, re.I) else value


def _seconds(text: str):
    return infobox.to_number((text or "").split(" : ")[-1])


def _years(text: str) -> list:
    return [int(year) for year in re.findall(r"\b(?:18|19|20)\d{2}\b", text or "")]


def review(specs: dict) -> list:
    """Les raisons de revoir une fiche, en phrases courtes ; une liste vide si tout se tient."""
    spec = lambda key: specs.get(key) or {}  # noqa: E731
    seen = lambda *keys: any(spec(key).get("corrected") for key in keys)  # noqa: E731
    power = infobox.power_in_ch(spec("power").get("value", "")) if spec("power") else None
    weight = infobox.weight_in_kg(spec("weight").get("value", "")) if spec("weight") else None
    speed = _speed(spec("top_speed").get("value", "")) if spec("top_speed") else None
    seconds = _seconds(spec("zero_100").get("value", "")) if spec("zero_100") else None
    reasons = []

    if power and speed and not seen("power", "top_speed"):
        expected = 190 * (power / 173) ** (1 / 3)
        if speed > expected * 1.28 or speed < expected * 0.62:
            reasons.append(f"Vitesse de {round(speed)} km/h peu cohérente avec {power} ch : sont-elles de la même version ?")

    if power and weight and power < 25 and weight > 900 and not seen("power", "weight"):
        reasons.append(f"{power} ch pour {weight} kg : la puissance vient-elle d'ailleurs dans l'article ?")

    if seconds and power and weight and not seen("zero_100", "power", "weight"):
        ratio = power / weight * 1000
        if (seconds < 3.5 and ratio < 250) or (seconds > 14 and ratio > 200):
            reasons.append(f"0 à 100 km/h en {seconds:g} s pour {round(ratio)} ch/t : est-ce la même version ?")

    production = spec("production")
    years = _years(production.get("value", ""))
    if production.get("source") == "EPA" and years and not seen("production"):
        if min(years) in EPA_FIRST_YEARS:
            reasons.append(f"Production lue dans la liste EPA, qui commence en 1984 : {min(years)} est-elle vraiment l'année de lancement ?")
        elif max(years) - min(years) >= 30:
            reasons.append(f"Production EPA sur {max(years) - min(years)} ans : plusieurs générations mêlées ?")
    return reasons
