"""Optional dependency discovery for /health and failure details."""

from __future__ import annotations

import importlib.util
import platform
import sys
from importlib import metadata
from typing import Any

from .constants import API_VERSION, PARSER_ID, PARSER_VERSION, SERVICE_ID

_DEPENDENCIES = {
    "rapidocr_onnxruntime": ("rapidocr-onnxruntime", "OCR", True),
    "onnxruntime": ("onnxruntime", "OCR runtime", True),
    "cv2": ("opencv-python", "computer vision", True),
    "numpy": ("numpy", "numeric", True),
    "skimage": ("scikit-image", "segmentation", True),
    "scipy": ("scipy", "scientific", True),
    "fastapi": ("fastapi", "HTTP", True),
    "uvicorn": ("uvicorn", "HTTP", True),
    "pydantic": ("pydantic", "HTTP", True),
    "multipart": ("python-multipart", "HTTP form uploads", True),
    "pymupdf": ("pymupdf", "PDF", False),
    "fitz": ("pymupdf", "PDF legacy import", False),
    "svgpathtools": ("svgpathtools", "SVG path parsing", False),
    "ezdxf": ("ezdxf", "DXF (optional)", False),
    "ifcopenshell": ("ifcopenshell", "IFC (optional)", False),
    "PIL": ("Pillow", "raster decode", True),
}


def _available(module_name: str) -> bool:
    try:
        return importlib.util.find_spec(module_name) is not None
    except (ImportError, ValueError):
        return False


def _version(distribution: str) -> str | None:
    try:
        return metadata.version(distribution)
    except metadata.PackageNotFoundError:
        return None


def optional_dependency_status() -> dict[str, Any]:
    status: dict[str, Any] = {}
    for module_name, (distribution, purpose, required) in _DEPENDENCIES.items():
        available = _available(module_name)
        if module_name == "fitz" and status.get("pymupdf", {}).get("available"):
            # PyMuPDF 1.28+ exposes both names; report the primary module only.
            continue
        status[module_name] = {
            "available": available,
            "distribution": distribution,
            "version": _version(distribution),
            "purpose": purpose,
            "required": required,
        }
    return status


def feature_flags() -> dict[str, Any]:
    deps = optional_dependency_status()
    pymupdf = deps.get("pymupdf", {}).get("available", False)
    svgpathtools = deps.get("svgpathtools", {}).get("available", False)
    ezdxf = deps.get("ezdxf", {}).get("available", False)
    ifcopenshell = deps.get("ifcopenshell", {}).get("available", False)
    return {
        "raster": True,
        "ocr": deps.get("rapidocr_onnxruntime", {}).get("available", False),
        "svg": True,
        "svg_paths": bool(svgpathtools),
        "pdf": bool(pymupdf),
        "pdf_vector": bool(pymupdf),
        "dxf": False,
        "dxf_dependency_present": bool(ezdxf),
        "ifc": False,
        "ifc_dependency_present": bool(ifcopenshell),
        "staircases": True,
        "preprocessing": True,
        "perspective_correction": True,
        "skew_correction": True,
    }


def health_payload() -> dict[str, Any]:
    return {
        "status": "ok",
        "service": SERVICE_ID,
        "apiVersion": API_VERSION,
        "parser": {"id": PARSER_ID, "version": PARSER_VERSION},
        "python": {"version": platform.python_version(), "implementation": platform.python_implementation(), "executable": sys.executable},
        "features": feature_flags(),
        "optionalDependencies": optional_dependency_status(),
        "supportedFormats": {
            "raster": ["png", "jpeg", "webp", "bmp", "tiff"],
            "vector": ["svg", "pdf"],
            "dependency_gated": ["dxf", "ifc"],
        },
        "defaultPort": 8790,
    }
