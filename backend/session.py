"""Who is calling. The session itself (login, signed cookie) belongs to Anıl's identity module (A-3):
its middleware authenticates every /api/* request and stores the account on request.state.identity_user.

Domains depend on these helpers instead of importing identity directly, so their routes stay closed (401)
when identity is not installed yet, and the customer always comes from the session, never from the request.
"""

from fastapi import Depends, HTTPException, Request


def current_user(request: Request):
    user = getattr(request.state, "identity_user", None)
    if user is None:
        raise HTTPException(401, "Giriş yapın.")
    return user


def customer_id(user) -> int:
    """Customer of the signed-in individual user or organization member."""
    if user.kind not in ("individual", "organization") or not user.customerId:
        raise HTTPException(403, "Bu işlem müşteri hesabı gerektirir.")
    return int(user.customerId)


def individual(user=Depends(current_user)):
    if user.kind != "individual":
        raise HTTPException(403, "Bu işlem bireysel hesap gerektirir.")
    return user


def organization_member(user=Depends(current_user)):
    if user.kind != "organization":
        raise HTTPException(403, "Bu işlem kurumsal hesap gerektirir.")
    return user


def organization_admin(user=Depends(current_user)):
    if user.kind != "organization" or user.role != "admin":
        raise HTTPException(403, "Organizasyon yöneticisi yetkisi gerekli.")
    return user


def platform_admin(user=Depends(current_user)):
    if user.kind != "admin":
        raise HTTPException(403, "Platform yöneticisi yetkisi gerekli.")
    return user
