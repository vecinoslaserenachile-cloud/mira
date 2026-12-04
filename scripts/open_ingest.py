#!/usr/bin/env python3
"""
MIRA Farito · Capa 2: Colector Open-Source Multi-Red (100% Código Abierto)
--------------------------------------------------------------------------
Lee los 60 actores regionales desde `data_imports/parsed_csv_actors.json` y
`public/api/dashboard.json`, recolecta publicaciones recientes usando librerías
abiertas (feedparser, instaloader, yt-dlp) y las envía por lote a D1 vía:
  POST https://mira.farito.cl/api/open-ingest/sync  (mode="batch")

Uso local / Docker / GitHub Actions:
  pip install -r scripts/requirements-open-ingest.txt
  set MIRA_API_KEY=mira_live_...
  python scripts/open_ingest.py --mode all --max-posts 3
"""

from __future__ import annotations

import argparse
import json
import os
import random
import re
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import requests

ROOT = Path(__file__).resolve().parent.parent
ACTORS_JSON = ROOT / "data_imports" / "parsed_csv_actors.json"
DASHBOARD_JSON = ROOT / "public" / "api" / "dashboard.json"

DEFAULT_ENDPOINT = os.environ.get(
    "MIRA_INGEST_ENDPOINT",
    "https://mira.farito.cl/api/open-ingest/sync",
)

RSS_FEEDS = [
    {
        "handle": "@prensaregional",
        "source_media": "Prensa Digital",
        "url": "https://news.google.com/rss/search?q=%22La+Serena%22+OR+%22Coquimbo%22+OR+%22Ovalle%22+when:3d&hl=es-419&gl=CL&ceid=CL:es-419",
    },
    {
        "handle": "@autoridadescoquimbo",
        "source_media": "Prensa Digital",
        "url": "https://news.google.com/rss/search?q=(%22Bernardo+Salinas%22+OR+%22Daniela+Norambuena%22+OR+%22Ali+Manouchehri%22+OR+%22Cristobal+Julia%22)+when:7d&hl=es-419&gl=CL&ceid=CL:es-419",
    },
    {
        "handle": "@elobservatodo.cl",
        "source_media": "Prensa Digital",
        "url": "https://www.elobservatodo.cl/rss.xml",
    },
    {
        "handle": "@guayacancl",
        "source_media": "Radio Regional",
        "url": "https://www.guayacanfm.cl/feed/",
    },
]


def load_actors() -> list[dict[str, Any]]:
    actors: list[dict[str, Any]] = []
    if DASHBOARD_JSON.exists():
        data = json.loads(DASHBOARD_JSON.read_text(encoding="utf-8"))
        actors.extend(data.get("accounts", []))
    elif ACTORS_JSON.exists():
        data = json.loads(ACTORS_JSON.read_text(encoding="utf-8"))
        actors.extend(data.get("uniqueActors", []))
    return actors


def collect_rss(max_per_feed: int = 8) -> list[dict[str, Any]]:
    try:
        import feedparser  # type: ignore
    except ImportError:
        print("[RSS] feedparser no instalado; omitiendo capa RSS local.")
        return []

    items: list[dict[str, Any]] = []
    for feed in RSS_FEEDS:
        try:
            parsed = feedparser.parse(feed["url"])
            for entry in parsed.entries[:max_per_feed]:
                title = getattr(entry, "title", "").strip()
                link = getattr(entry, "link", "").strip()
                pub = getattr(entry, "published", "") or getattr(entry, "updated", "")
                pub_date = datetime.now(timezone.utc).strftime("%Y-%m-%d")
                if pub:
                    try:
                        from email.utils import parsedate_to_datetime
                        pub_date = parsedate_to_datetime(pub).strftime("%Y-%m-%d")
                    except Exception:
                        pass
                if title and link:
                    items.append({
                        "handle": feed["handle"],
                        "published_at": pub_date,
                        "format": "Imagen",
                        "source_media": feed["source_media"],
                        "caption": title,
                        "post_url": link,
                        "source_channel": "free_rss",
                        "likes": 0,
                        "comments": 0,
                    })
        except Exception as exc:
            print(f"[RSS] Error en {feed['url']}: {exc}")
    return items


def collect_instagram_meta_api(actors: list[dict[str, Any]], max_posts: int = 3, limit_actors: int = 0) -> list[dict[str, Any]]:
    token = os.environ.get("META_ACCESS_TOKEN", "").strip()
    ig_user_id = os.environ.get("META_IG_USER_ID", "").strip()
    if not token or not ig_user_id:
        print("[Meta API] META_ACCESS_TOKEN o META_IG_USER_ID no definidos; omitiendo.")
        return []

    ig_actors = [
        a for a in actors
        if str(a.get("network", "INSTAGRAM")).upper() == "INSTAGRAM" and a.get("handle")
    ]
    if limit_actors > 0:
        ig_actors = ig_actors[:limit_actors]

    items: list[dict[str, Any]] = []
    for actor in ig_actors:
        handle = str(actor["handle"]).lstrip("@").strip()
        if not handle:
            continue
        high_freq = {
            "daniela.laserena", "informateserena", "nicoveliz_rrss", "muni_laserena",
            "vecinoslaserena2", "eldia.cl", "miradiols", "guayacancl", "tvnredcoquimbo", "laserena4",
        }
        effective_limit = max(max_posts, 30) if handle.lower() in high_freq else max(max_posts, 15)
        fields = f"business_discovery.username({handle}){{followers_count,media.limit({effective_limit}){{id,caption,like_count,comments_count,media_type,media_url,thumbnail_url,permalink,timestamp}}}}"
        url = f"https://graph.facebook.com/v21.0/{ig_user_id}"
        try:
            res = requests.get(url, params={"fields": fields, "access_token": token}, timeout=15)
            data = res.json()
            media_list = data.get("business_discovery", {}).get("media", {}).get("data", [])
            if not res.ok or not isinstance(media_list, list):
                err_msg = data.get("error", {}).get("message", f"HTTP {res.status_code}")
                print(f"[Meta API] @{handle} omitido ({err_msg})")
                continue
            for m in media_list:
                caption = (m.get("caption") or "").strip()
                if not caption:
                    continue
                m_type = str(m.get("media_type") or "").upper()
                fmt = "Reel" if m_type == "VIDEO" else "Carrusel" if m_type == "CAROUSEL_ALBUM" else "Imagen"
                items.append({
                    "handle": f"@{handle}",
                    "published_at": str(m.get("timestamp") or "")[:10] or datetime.now(timezone.utc).strftime("%Y-%m-%d"),
                    "format": fmt,
                    "source_media": "Redes Sociales",
                    "caption": caption[:900],
                    "post_url": str(m.get("permalink") or ""),
                    "image_url": str(m.get("thumbnail_url") or m.get("media_url") or ""),
                    "likes": int(m.get("like_count") or 0),
                    "comments": int(m.get("comments_count") or 0),
                    "source_channel": "meta_graph_api",
                })
            time.sleep(0.25)
        except Exception as exc:
            print(f"[Meta API] @{handle} error ({exc})")
    return items


def collect_instagram(actors: list[dict[str, Any]], max_posts: int = 2, limit_actors: int = 0) -> list[dict[str, Any]]:
    try:
        import instaloader  # type: ignore
    except ImportError:
        print("[IG] instaloader no instalado; omitiendo capa Instagram.")
        return []

    loader = instaloader.Instaloader(
        download_pictures=False,
        download_videos=False,
        download_video_thumbnails=False,
        download_geotags=False,
        download_comments=False,
        save_metadata=False,
        quiet=True,
    )

    ig_user = os.environ.get("IG_SESSION_USER", "").strip()
    ig_session_file = os.environ.get("IG_SESSION_FILE", "").strip()
    if ig_user:
        try:
            if ig_session_file and Path(ig_session_file).exists():
                loader.load_session_from_file(ig_user, ig_session_file)
            else:
                loader.load_session_from_file(ig_user)
            print(f"[IG] Sesión cargada para @{ig_user}")
        except Exception as exc:
            print(f"[IG] No se pudo cargar sesión: {exc}")

    ig_actors = [
        a for a in actors
        if str(a.get("network", "INSTAGRAM")).upper() == "INSTAGRAM" and a.get("handle")
    ]
    if limit_actors > 0:
        ig_actors = ig_actors[:limit_actors]

    items: list[dict[str, Any]] = []
    for actor in ig_actors:
        handle = str(actor["handle"]).lstrip("@").strip()
        if not handle:
            continue
        try:
            profile = instaloader.Profile.from_username(loader.context, handle)
            count = 0
            for post in profile.get_posts():
                caption = (post.caption or "").strip() or f"Publicación reciente de @{handle}"
                post_url = f"https://www.instagram.com/p/{post.shortcode}/"
                fmt = "Reel" if post.is_video else "Imagen"
                items.append({
                    "handle": f"@{handle}",
                    "published_at": post.date_utc.strftime("%Y-%m-%d"),
                    "format": fmt,
                    "source_media": "Redes Sociales",
                    "caption": caption[:900],
                    "post_url": post_url,
                    "likes": int(post.likes or 0),
                    "comments": int(post.comments or 0),
                    "source_channel": "open_instaloader",
                })
                count += 1
                if count >= max_posts:
                    break
            time.sleep(random.uniform(2.5, 5.0))
        except Exception as exc:
            print(f"[IG] @{handle} omitido ({exc})")
            time.sleep(2.0)

    return items


def collect_ytdlp_urls(urls: list[tuple[str, str]], max_posts: int = 2) -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    for handle, url in urls:
        try:
            proc = subprocess.run(
                [
                    sys.executable,
                    "-m",
                    "yt_dlp",
                    "--dump-json",
                    "--flat-playlist",
                    "--playlist-end",
                    str(max_posts),
                    url,
                ],
                capture_output=True,
                text=True,
                timeout=45,
                check=False,
            )
            if proc.returncode != 0:
                continue
            for line in proc.stdout.splitlines():
                line = line.strip()
                if not line:
                    continue
                meta = json.loads(line)
                title = meta.get("title") or meta.get("description") or ""
                webpage_url = meta.get("webpage_url") or meta.get("url") or ""
                upload_date = str(meta.get("upload_date") or "")
                pub_at = (
                    f"{upload_date[:4]}-{upload_date[4:6]}-{upload_date[6:8]}"
                    if re.match(r"^\d{8}$", upload_date)
                    else datetime.now(timezone.utc).strftime("%Y-%m-%d")
                )
                if title and webpage_url:
                    items.append({
                        "handle": handle,
                        "published_at": pub_at,
                        "format": "Video",
                        "source_media": "Redes Sociales" if "tiktok.com" in webpage_url else "Televisión",
                        "caption": str(title)[:800],
                        "post_url": webpage_url,
                        "likes": int(meta.get("like_count") or 0),
                        "comments": int(meta.get("comment_count") or 0),
                        "source_channel": "open_ytdlp",
                    })
        except Exception as exc:
            print(f"[yt-dlp] {handle} error: {exc}")
    return items


def push_to_mira(endpoint: str, api_key: str, items: list[dict[str, Any]]) -> None:
    if not items:
        print("[MIRA] 0 items para enviar.")
        return

    chunk_size = 25
    for i in range(0, len(items), chunk_size):
        chunk = items[i : i + chunk_size]
        res = requests.post(
            endpoint,
            headers={
                "Content-Type": "application/json",
                "x-api-key": api_key,
            },
            json={"mode": "batch", "items": chunk},
            timeout=60,
        )
        print(f"[MIRA] Lote {i // chunk_size + 1}: HTTP {res.status_code} -> {res.text[:300]}")
        res.raise_for_status()


def filter_actors_by_universe(actors: list[dict[str, Any]], universe: str) -> list[dict[str, Any]]:
    if not universe or universe == "all":
        return actors
    out: list[dict[str, Any]] = []
    for a in actors:
        cat = str(a.get("category", "")).lower()
        if universe == "influencers" and ("influencer" in cat or "creador" in cat):
            out.append(a)
        elif universe == "servicios" and any(k in cat for k in ("servicios", "emergenc", "fiscalizaci", "seremi", "superintend")):
            out.append(a)
        elif universe == "parlamentarios" and any(k in cat for k in ("diputad", "senad", "parlament")):
            out.append(a)
        elif universe == "municipios" and any(k in cat for k in ("municipal", "alcald", "gobernador", "institucional")):
            out.append(a)
        elif universe == "medios" and not any(
            k in cat for k in ("influencer", "creador", "servicios", "emergenc", "fiscalizaci", "seremi", "superintend", "diputad", "senad", "parlament", "municipal", "alcald", "gobernador", "institucional")
        ):
            out.append(a)
    return out


def main() -> int:
    parser = argparse.ArgumentParser(description="MIRA Farito Open-Source Multi-Layer Collector")
    parser.add_argument("--mode", choices=["all", "rss", "instagram", "meta", "ytdlp"], default="all")
    parser.add_argument("--universe", choices=["all", "parlamentarios", "municipios", "medios", "influencers", "servicios"], default="all")
    parser.add_argument("--max-posts", type=int, default=2)
    parser.add_argument("--limit-actors", type=int, default=0)
    parser.add_argument("--actors", default="", help="Lista separada por comas de handles especificos a sondear")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--endpoint", default=DEFAULT_ENDPOINT)
    args = parser.parse_args()

    actors = filter_actors_by_universe(load_actors(), args.universe)
    if args.actors.strip():
        wanted = {h.strip().lstrip("@").lower() for h in args.actors.split(",") if h.strip()}
        actors = [a for a in actors if str(a.get("handle") or "").lstrip("@").lower() in wanted]
    print(f"[MIRA Open Ingest] Actores cargados: {len(actors)} | modo={args.mode} | universo={args.universe}")

    collected: list[dict[str, Any]] = []
    if args.mode in ("all", "rss"):
        rss_items = collect_rss()
        print(f"[RSS] Recolectados: {len(rss_items)}")
        collected.extend(rss_items)

    if args.mode == "meta":
        meta_items = collect_instagram_meta_api(actors, max_posts=args.max_posts, limit_actors=args.limit_actors)
        print(f"[Meta API] Recolectados: {len(meta_items)}")
        collected.extend(meta_items)

    if args.mode in ("all", "instagram"):
        if os.environ.get("META_ACCESS_TOKEN") and os.environ.get("META_IG_USER_ID"):
            meta_items = collect_instagram_meta_api(actors, max_posts=args.max_posts, limit_actors=args.limit_actors)
            print(f"[Meta API] Recolectados: {len(meta_items)}")
            collected.extend(meta_items)
        else:
            ig_items = collect_instagram(actors, max_posts=args.max_posts, limit_actors=args.limit_actors)
            print(f"[IG] Recolectados: {len(ig_items)}")
            collected.extend(ig_items)

    if args.mode in ("all", "ytdlp"):
        yt_targets = [
            ("@munilaserena", "https://www.youtube.com/@Munilaserena/videos"),
            ("@miradiols", "https://www.youtube.com/@MiRadioCL/videos"),
        ]
        for a in actors:
            tt = str(a.get("tiktok_handle") or "").strip().lstrip("@")
            if tt:
                yt_targets.append((str(a.get("handle") or f"@{tt}"), f"https://www.tiktok.com/@{tt}"))
        yt_items = collect_ytdlp_urls(yt_targets, max_posts=args.max_posts)
        print(f"[yt-dlp] Recolectados: {len(yt_items)}")
        collected.extend(yt_items)

    print(f"[MIRA Open Ingest] Total combinado: {len(collected)}")

    if args.dry_run:
        print(json.dumps(collected[:5], ensure_ascii=False, indent=2))
        return 0

    api_key = os.environ.get("MIRA_API_KEY", "").strip()
    if (not api_key or api_key == "AQUI_TU_MIRA_LIVE") and (ROOT / "mira_live.txt").exists():
        api_key = (ROOT / "mira_live.txt").read_text(encoding="utf-8").strip()
    if not api_key or api_key == "AQUI_TU_MIRA_LIVE":
        print("ERROR: Define MIRA_API_KEY (desde mira.farito.cl -> API v1) para enviar a D1.", file=sys.stderr)
        return 1

    push_to_mira(args.endpoint, api_key, collected)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
