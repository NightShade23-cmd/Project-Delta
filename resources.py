"""Goal notes, nested sub-sections, learning sources, and file attachments for Delta.

Backward-compatible with V2 `goal_notes[goal_id] = {"notes": ..., "sources": ...}`:
existing entries automatically gain empty `sections` and `attachments` lists.
"""

from __future__ import annotations

import mimetypes
import re
import secrets
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

from data_store import ensure_schema
from goals import find_goal
from mindmap import default_mind_map, normalize_mind_map, sync_root_title
from validation import today_iso

VALID_SOURCE_TYPES: tuple[str, ...] = ("article", "video", "book", "course", "other")
MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024  # 25 MB safety limit per file

_SOURCE_ID_RE = re.compile(r"^s(\d+)$")
_SECTION_ID_RE = re.compile(r"^sec(\d+)$")
_SAFE_FILENAME_RE = re.compile(r"[^A-Za-z0-9._-]+")

_INLINE_IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp"}
_INLINE_PDF_EXTS = {".pdf"}
_DOC_EXTS = {".pdf", ".doc", ".docx", ".txt", ".md", ".rtf", ".odt", ".csv", ".xls", ".xlsx"}
_PPT_EXTS = {".ppt", ".pptx", ".odp", ".key"}
_MEDIA_EXTS = {".mp3", ".wav", ".m4a", ".ogg", ".mp4", ".webm", ".mov"}
_IMAGE_EXTS = _INLINE_IMAGE_EXTS | {".svg"}


def classify_attachment(filename: str) -> str:
    ext = Path(filename).suffix.lower()
    if ext in _IMAGE_EXTS:
        return "image"
    if ext in _PPT_EXTS:
        return "presentation"
    if ext in _DOC_EXTS:
        return "document"
    if ext in _MEDIA_EXTS:
        return "media"
    return "other"


def is_safe_inline_extension(filename: str) -> bool:
    ext = Path(filename).suffix.lower()
    return ext in _INLINE_IMAGE_EXTS or ext in _INLINE_PDF_EXTS


def sanitize_filename(raw_name: str) -> str:
    base = Path(raw_name or "file").name.strip()
    if not base or base in (".", ".."):
        return "file"
    cleaned = _SAFE_FILENAME_RE.sub("_", base).strip("._")
    if not cleaned:
        return "file"
    # Preserve extension while capping length
    if len(cleaned) > 120:
        stem = Path(cleaned).stem[:100]
        ext = Path(cleaned).suffix[:16]
        return f"{stem}{ext}"
    return cleaned


def _next_prefixed_id(items: list[dict[str, Any]], pattern: re.Pattern[str], prefix: str) -> str:
    highest = 0
    existing = set()
    for item in items:
        raw_id = item.get("id")
        if isinstance(raw_id, str):
            existing.add(raw_id)
            match = pattern.match(raw_id)
            if match:
                highest = max(highest, int(match.group(1)))
    num = highest + 1
    while f"{prefix}{num}" in existing:
        num += 1
    return f"{prefix}{num}"


def _collect_sections(sections: list[dict[str, Any]], out: list[dict[str, Any]] | None = None) -> list[dict[str, Any]]:
    if out is None:
        out = []
    for sec in sections:
        out.append(sec)
        children = sec.get("children")
        if isinstance(children, list):
            _collect_sections(children, out)
    return out


def _validate_url(url: str | None) -> str:
    if url is None:
        return ""
    if not isinstance(url, str):
        raise ValueError("url must be a string.")
    cleaned = url.strip()
    if cleaned == "":
        return ""
    parsed = urlparse(cleaned)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise ValueError("Source URL must start with http:// or https://.")
    return cleaned


def _validate_source_type(source_type: str | None) -> str:
    if source_type is None or not str(source_type).strip():
        return "other"
    cleaned = str(source_type).strip().lower()
    if cleaned not in VALID_SOURCE_TYPES:
        allowed = ", ".join(VALID_SOURCE_TYPES)
        raise ValueError(f"source_type must be one of: {allowed}.")
    return cleaned


def _normalize_node(node: dict[str, Any]) -> dict[str, Any]:
    if not isinstance(node.get("notes"), str):
        node["notes"] = ""
    if not isinstance(node.get("sources"), list):
        node["sources"] = []
    if not isinstance(node.get("attachments"), list):
        node["attachments"] = []
    if "children" in node:
        if not isinstance(node["children"], list):
            node["children"] = []
        for child in node["children"]:
            if isinstance(child, dict):
                _normalize_node(child)
    return node


def _ensure_bucket(data: dict[str, Any], goal_id: str) -> dict[str, Any]:
    ensure_schema(data)
    find_goal(data, goal_id)
    bucket = data["goal_notes"].get(goal_id)
    if not isinstance(bucket, dict):
        bucket = {"notes": "", "sources": [], "attachments": [], "sections": []}
        data["goal_notes"][goal_id] = bucket
    if not isinstance(bucket.get("notes"), str):
        bucket["notes"] = ""
    if not isinstance(bucket.get("sources"), list):
        bucket["sources"] = []
    if not isinstance(bucket.get("attachments"), list):
        bucket["attachments"] = []
    if not isinstance(bucket.get("sections"), list):
        bucket["sections"] = []
    for sec in bucket["sections"]:
        if isinstance(sec, dict):
            _normalize_node(sec)
    return bucket


def _find_section_and_parent(
    sections: list[dict[str, Any]],
    section_id: str,
) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    for sec in sections:
        if sec.get("id") == section_id:
            return sec, sections
        children = sec.get("children", [])
        if isinstance(children, list):
            try:
                return _find_section_and_parent(children, section_id)
            except KeyError:
                continue
    raise KeyError(f"Sub-section not found: {section_id}")


def _resolve_target_node(bucket: dict[str, Any], section_id: str | None) -> dict[str, Any]:
    if section_id is None or not str(section_id).strip():
        return bucket
    node, _ = _find_section_and_parent(bucket["sections"], str(section_id).strip())
    return node


def _serialize_section_tree(sections: list[dict[str, Any]]) -> list[dict[str, Any]]:
    result = []
    for sec in sections:
        result.append(
            {
                "id": sec["id"],
                "title": sec["title"],
                "notes": sec.get("notes", ""),
                "sources": list(sec.get("sources", [])),
                "attachments": list(sec.get("attachments", [])),
                "children": _serialize_section_tree(sec.get("children", [])),
            }
        )
    return result


def get_notes_tree(data: dict[str, Any]) -> list[dict[str, Any]]:
    """Return every goal with its nested sub-section tree for the sidebar."""
    ensure_schema(data)
    tree: list[dict[str, Any]] = []
    for goal in data["goals"]:
        gid = goal["id"]
        raw = data["goal_notes"].get(gid)
        sections = raw.get("sections", []) if isinstance(raw, dict) and isinstance(raw.get("sections"), list) else []

        def _nav_nodes(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
            return [
                {
                    "id": s["id"],
                    "title": s["title"],
                    "children": _nav_nodes(s.get("children", [])),
                }
                for s in items
                if isinstance(s, dict) and s.get("id")
            ]

        tree.append(
            {
                "goal_id": gid,
                "title": goal["title"],
                "status": goal.get("status", "active"),
                "sections": _nav_nodes(sections),
            }
        )
    return tree


def get_goal_resources(
    data: dict[str, Any],
    goal_id: str,
    *,
    section_id: str | None = None,
) -> dict[str, Any]:
    """Return goal metadata, full section tree, and the active node's content."""
    ensure_schema(data)
    goal = find_goal(data, goal_id)
    raw = data["goal_notes"].get(goal_id)
    if not isinstance(raw, dict):
        if section_id:
            raise KeyError(f"Sub-section not found: {section_id}")
        return {
            "goal": goal,
            "section_id": None,
            "section_title": None,
            "notes": "",
            "sources": [],
            "attachments": [],
            "mind_map": default_mind_map(goal["title"]),
            "sections": [],
        }

    bucket = _ensure_bucket(data, goal_id)
    node = _resolve_target_node(bucket, section_id)
    active_sid = node["id"] if section_id and str(section_id).strip() else None
    active_title = node["title"] if active_sid else None
    node_root_title = active_title or goal["title"]
    node_map = normalize_mind_map(node.get("mind_map"), node_root_title)

    return {
        "goal": goal,
        "section_id": active_sid,
        "section_title": active_title,
        "notes": node.get("notes", ""),
        "sources": list(node.get("sources", [])),
        "attachments": list(node.get("attachments", [])),
        "mind_map": node_map,
        "sections": _serialize_section_tree(bucket["sections"]),
    }


def update_goal_mind_map(
    data: dict[str, Any],
    goal_id: str,
    mind_map: dict[str, Any],
    *,
    section_id: str | None = None,
) -> dict[str, Any]:
    """Save the interactive mind-map for a goal or one of its sub-sections."""
    bucket = _ensure_bucket(data, goal_id)
    goal = find_goal(data, goal_id)
    node = _resolve_target_node(bucket, section_id)
    root_title = node["title"] if section_id and str(section_id).strip() else goal["title"]
    node["mind_map"] = normalize_mind_map(mind_map, root_title)
    return get_goal_resources(data, goal_id, section_id=section_id)


def add_goal_section(
    data: dict[str, Any],
    goal_id: str,
    *,
    title: str,
    parent_section_id: str | None = None,
) -> dict[str, Any]:
    """Create a new sub-section under a goal (or nested inside a parent sub-section)."""
    if not isinstance(title, str) or not title.strip():
        raise ValueError("Sub-section title is required.")
    bucket = _ensure_bucket(data, goal_id)
    all_sections = _collect_sections(bucket["sections"])
    new_section: dict[str, Any] = {
        "id": _next_prefixed_id(all_sections, _SECTION_ID_RE, "sec"),
        "title": title.strip(),
        "notes": "",
        "sources": [],
        "attachments": [],
        "children": [],
    }
    if parent_section_id and str(parent_section_id).strip():
        parent, _ = _find_section_and_parent(bucket["sections"], str(parent_section_id).strip())
        parent.setdefault("children", []).append(new_section)
    else:
        bucket["sections"].append(new_section)
    return new_section


def rename_goal_section(
    data: dict[str, Any],
    goal_id: str,
    section_id: str,
    *,
    title: str,
) -> dict[str, Any]:
    if not isinstance(title, str) or not title.strip():
        raise ValueError("Sub-section title is required.")
    bucket = _ensure_bucket(data, goal_id)
    node, _ = _find_section_and_parent(bucket["sections"], section_id)
    node["title"] = title.strip()
    if isinstance(node.get("mind_map"), dict):
        node["mind_map"] = sync_root_title(node["mind_map"], node["title"])
    return node


def delete_goal_section(
    data: dict[str, Any],
    goal_id: str,
    section_id: str,
    *,
    files_dir: Path | None = None,
) -> None:
    """Delete a sub-section (and any nested children + attachment files)."""
    bucket = _ensure_bucket(data, goal_id)
    node, parent_list = _find_section_and_parent(bucket["sections"], section_id)
    if files_dir is not None:
        for desc in _collect_sections([node]):
            for att in desc.get("attachments", []):
                stored = att.get("stored_name")
                if isinstance(stored, str) and stored:
                    target = (files_dir / stored).resolve()
                    try:
                        target.relative_to(files_dir.resolve())
                        if target.exists():
                            target.unlink()
                    except (ValueError, OSError):
                        pass
    parent_list[:] = [s for s in parent_list if s.get("id") != section_id]


def update_goal_notes(
    data: dict[str, Any],
    goal_id: str,
    notes: str,
    *,
    section_id: str | None = None,
) -> dict[str, Any]:
    """Save study notes for a goal or one of its sub-sections."""
    if not isinstance(notes, str):
        raise ValueError("notes must be a string.")
    bucket = _ensure_bucket(data, goal_id)
    node = _resolve_target_node(bucket, section_id)
    node["notes"] = notes
    return get_goal_resources(data, goal_id, section_id=section_id)


def add_goal_source(
    data: dict[str, Any],
    goal_id: str,
    *,
    title: str,
    url: str = "",
    source_type: str = "other",
    notes: str = "",
    section_id: str | None = None,
    today: str | None = None,
) -> dict[str, Any]:
    """Append a learning source to a goal or sub-section."""
    if not isinstance(title, str) or not title.strip():
        raise ValueError("Source title is required.")
    clean_url = _validate_url(url)
    clean_type = _validate_source_type(source_type)
    clean_notes = notes.strip() if isinstance(notes, str) else ""

    bucket = _ensure_bucket(data, goal_id)
    node = _resolve_target_node(bucket, section_id)
    source = {
        "id": _next_prefixed_id(node["sources"], _SOURCE_ID_RE, "s"),
        "title": title.strip(),
        "url": clean_url,
        "source_type": clean_type,
        "notes": clean_notes,
        "created_at": today_iso() if today is None else today,
    }
    node["sources"].append(source)
    return source


def delete_goal_source(
    data: dict[str, Any],
    goal_id: str,
    source_id: str,
    *,
    section_id: str | None = None,
) -> None:
    """Remove a learning source from a goal or sub-section."""
    bucket = _ensure_bucket(data, goal_id)
    node = _resolve_target_node(bucket, section_id)
    before = len(node["sources"])
    node["sources"] = [s for s in node["sources"] if s.get("id") != source_id]
    if len(node["sources"]) == before:
        raise KeyError(f"Source not found: {source_id}")


def save_goal_attachment(
    data: dict[str, Any],
    goal_id: str,
    *,
    filename: str,
    content: bytes,
    content_type: str | None = None,
    files_dir: Path,
    section_id: str | None = None,
    today: str | None = None,
) -> dict[str, Any]:
    """Persist an uploaded document, presentation, photo, or file locally."""
    if not isinstance(content, (bytes, bytearray)) or len(content) == 0:
        raise ValueError("Uploaded file is empty.")
    if len(content) > MAX_ATTACHMENT_BYTES:
        limit_mb = MAX_ATTACHMENT_BYTES // (1024 * 1024)
        raise ValueError(f"File exceeds the {limit_mb} MB upload limit.")

    bucket = _ensure_bucket(data, goal_id)
    node = _resolve_target_node(bucket, section_id)

    clean_name = sanitize_filename(filename)
    guessed_type, _ = mimetypes.guess_type(clean_name)
    resolved_type = (
        guessed_type
        or (content_type.split(";")[0].strip() if content_type else None)
        or "application/octet-stream"
    )
    attachment_id = f"att_{secrets.token_hex(4)}"
    stored_name = f"{attachment_id}_{clean_name}"

    files_dir.mkdir(parents=True, exist_ok=True)
    target = (files_dir / stored_name).resolve()
    target.relative_to(files_dir.resolve())
    target.write_bytes(bytes(content))

    record = {
        "id": attachment_id,
        "filename": clean_name,
        "stored_name": stored_name,
        "content_type": resolved_type,
        "size_bytes": len(content),
        "category": classify_attachment(clean_name),
        "uploaded_at": today_iso() if today is None else today,
    }
    node["attachments"].append(record)
    return record


def find_attachment(data: dict[str, Any], attachment_id: str) -> dict[str, Any]:
    """Locate an attachment metadata record across all goals & sub-sections."""
    ensure_schema(data)
    for bucket in data["goal_notes"].values():
        if not isinstance(bucket, dict):
            continue
        for att in bucket.get("attachments", []):
            if att.get("id") == attachment_id:
                return att
        for sec in _collect_sections(bucket.get("sections", [])):
            for att in sec.get("attachments", []):
                if att.get("id") == attachment_id:
                    return att
    raise KeyError(f"Attachment not found: {attachment_id}")


def delete_goal_attachment(
    data: dict[str, Any],
    goal_id: str,
    attachment_id: str,
    *,
    files_dir: Path,
    section_id: str | None = None,
) -> None:
    """Remove an attachment record and delete its stored file."""
    bucket = _ensure_bucket(data, goal_id)
    node = _resolve_target_node(bucket, section_id)
    target_record = next(
        (att for att in node["attachments"] if att.get("id") == attachment_id),
        None,
    )
    if target_record is None:
        raise KeyError(f"Attachment not found: {attachment_id}")

    stored_name = target_record.get("stored_name", "")
    if stored_name:
        file_path = (files_dir / stored_name).resolve()
        try:
            file_path.relative_to(files_dir.resolve())
            if file_path.exists():
                file_path.unlink()
        except (ValueError, OSError):
            pass

    node["attachments"] = [att for att in node["attachments"] if att.get("id") != attachment_id]
