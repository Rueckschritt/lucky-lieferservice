"""Erzeugt ein VAPID-Schluesselpaar (P-256) fuer Web Push, als base64url.

Ausgabe als JSON: {"publicKey": "...", "privateKey": "..."}
"""
import base64
import json

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec


def b64u(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


def generate() -> dict:
    key = ec.generate_private_key(ec.SECP256R1())
    d = key.private_numbers().private_value.to_bytes(32, "big")
    pub = key.public_key().public_bytes(
        serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint
    )
    return {"publicKey": b64u(pub), "privateKey": b64u(d)}


if __name__ == "__main__":
    print(json.dumps(generate(), indent=2))
