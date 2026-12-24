from fastapi import APIRouter

from app.api.v1 import (
    admin,
    answers,
    assistant,
    auth,
    background,
    budgets,
    conversations,
    images,
    meeting,
    models,
    plans,
    providers,
    routing,
    system,
    tracking,
    usage,
    users,
)

api_router = APIRouter(prefix="/api/v1")
api_router.include_router(auth.router)
api_router.include_router(users.router)
api_router.include_router(plans.router)
api_router.include_router(tracking.router)
api_router.include_router(providers.router)
api_router.include_router(models.router)
api_router.include_router(routing.router)
api_router.include_router(answers.router)
api_router.include_router(meeting.router)
api_router.include_router(assistant.router)
api_router.include_router(background.router)
api_router.include_router(conversations.router)
api_router.include_router(images.router)
api_router.include_router(usage.router)
api_router.include_router(budgets.router)
api_router.include_router(admin.router)
api_router.include_router(system.router)
