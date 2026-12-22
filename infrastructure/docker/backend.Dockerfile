FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1
WORKDIR /srv
COPY apps/backend/requirements.lock .
RUN pip install -r requirements.lock
COPY apps/backend/alembic.ini .
COPY apps/backend/alembic ./alembic
COPY apps/backend/app ./app
RUN useradd --system --no-create-home quickassist
USER quickassist
EXPOSE 8200
# Migrations run before the server starts. With several replicas, run them as a separate job instead.
CMD ["sh", "-c", "alembic upgrade head && exec uvicorn app.main:create_app --factory --host 0.0.0.0 --port 8200 --no-access-log --no-server-header"]
