import os

from dotenv import load_dotenv
load_dotenv()

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from routers.events import router as events_router
from routers.recommend import router as recommend_router
from routers.users import router as users_router
from routers import auth
from routers import courses
from routers import courses
from routers import learning_path
from routers import courses
from routers import learning_path
from routers import roadmaps
from routers import progress
from routers import github_auth
from routers import resume
from routers import resources
from routers import skill_graph
from routers import quiz
from routers import skill_profile
from db.database import engine, Base

# Import all models to ensure metadata.create_all registers them
import models.course
import models.course_prerequisite
import models.course_resource
import models.event
import models.skill_profile
import models.skill_weight
import models.user
import models.user_skill

app = FastAPI(title="AI Learning Path Recommendation System")

def parse_extra_allowed_origins(raw: str | None) -> list[str]:
    """Parse comma-separated HTTPS or http://localhost origins without wildcards."""
    if not raw:
        return []
    parsed: list[str] = []
    for item in raw.split(","):
        origin = item.strip().rstrip("/")
        if not origin or "*" in origin:
            continue
        is_https = origin.startswith("https://") and len(origin) > len("https://")
        is_localhost = origin == "http://localhost" or origin.startswith("http://localhost:")
        if (is_https or is_localhost) and origin not in parsed:
            parsed.append(origin)
    return parsed


allowed_origins = [
    "http://localhost:5173",              # local dev
    "http://127.0.0.1:8000",              # local dev fallback
    "https://adaptive-learning-system-with-integ.vercel.app",    # vercel deployment
]
for extra_origin in parse_extra_allowed_origins(os.getenv("EXTRA_ALLOWED_ORIGINS")):
    if extra_origin not in allowed_origins:
        allowed_origins.append(extra_origin)

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(recommend_router, prefix="/recommend", tags=["recommend"])
app.include_router(events_router, prefix="/events", tags=["events"])
app.include_router(users_router, prefix="/users", tags=["users"])
app.include_router(auth.router, prefix="/auth", tags=["auth"])
app.include_router(courses.router, prefix="/courses", tags=["courses"])
app.include_router(
    learning_path.router,
    prefix="/learning-path",
    tags=["learning-path"]
)
app.include_router(roadmaps.router, prefix="/roadmaps", tags=["roadmaps"])
app.include_router(progress.router, prefix="/progress", tags=["progress"])
from routers.github_auth import router as github_router
app.include_router(github_router)
app.include_router(resume.router, prefix="/resume", tags=["resume"])
app.include_router(resources.router, prefix="/courses", tags=["resources"])
app.include_router(skill_graph.router, prefix="/skill-graph", tags=["skill-graph"])
app.include_router(quiz.router, prefix="/quiz", tags=["quiz"])
app.include_router(skill_profile.router, prefix="/skill-profile", tags=["skill-profile"])

from routers.chat import router as chat_router
app.include_router(chat_router)

@app.get("/")
def health_check():
    return {"status": "backend running"}
