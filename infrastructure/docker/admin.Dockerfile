FROM node:22-alpine AS build
WORKDIR /src
COPY package.json package-lock.json ./
COPY apps/admin-panel/package.json apps/admin-panel/
COPY packages/shared-types/package.json packages/shared-types/
COPY packages/shared-config/package.json packages/shared-config/
COPY packages/ui/package.json packages/ui/
RUN npm ci
COPY packages packages
COPY apps/admin-panel apps/admin-panel
RUN npm run build --workspace @quickassist/admin-panel

FROM nginxinc/nginx-unprivileged:1.29-alpine
COPY infrastructure/docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY infrastructure/docker/headers.admin.conf /etc/nginx/headers.conf
COPY --from=build /src/apps/admin-panel/dist /usr/share/nginx/html
EXPOSE 8080
