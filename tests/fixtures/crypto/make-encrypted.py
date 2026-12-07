"""Encrypted variants of tests/fixtures/text.pdf, made with pypdf (an independent
implementation) to test the export engine's decryption. Needs: pip install pypdf cryptography.
Usage: python tests/fixtures/crypto/make-encrypted.py"""
from pathlib import Path
from pypdf import PdfReader, PdfWriter

here = Path(__file__).parent
src = here.parent / "text.pdf"
variants = [
    ("rc4-40", "RC4-40", "user", "owner"),
    ("rc4-128", "RC4-128", "user", "owner"),
    ("aes-128", "AES-128", "user", "owner"),
    ("aes-256-r5", "AES-256-R5", "user", "owner"),
    ("aes-256", "AES-256", "user", "owner"),
    ("aes-256-owner-only", "AES-256", "", "owner"),
    ("rc4-128-owner-only", "RC4-128", "", "owner"),
]
for name, algo, user, owner in variants:
    w = PdfWriter(clone_from=PdfReader(src))
    w.encrypt(user_password=user, owner_password=owner, algorithm=algo, permissions_flag=-3904 if user == "" else -1)
    w.add_metadata({"/Title": "Encrypted title é"})
    with open(here / f"{name}.pdf", "wb") as f:
        w.write(f)
print("ok")
