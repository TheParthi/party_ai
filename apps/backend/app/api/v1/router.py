from fastapi import APIRouter

from app.api.v1 import admin, auth, models, providers, system, users

api_router = APIRouter(prefix="/api/v1")
api_router.include_router(auth.router)
api_router.include_router(users.router)
api_router.include_router(providers.router)
api_router.include_router(models.router)
api_router.include_router(admin.router)
api_router.include_router(system.router)
