FROM node:22-alpine AS build
WORKDIR /src
COPY package.json package-lock.json ./
COPY apps/website/package.json apps/website/
COPY packages/shared-types/package.json packages/shared-types/
COPY packages/shared-config/package.json packages/shared-config/
COPY packages/ui/package.json packages/ui/
RUN npm ci
COPY packages packages
COPY apps/website apps/website
ARG WEBSITE_URL=""
RUN WEBSITE_URL="$WEBSITE_URL" npm run build --workspace @quickassist/website

FROM nginxinc/nginx-unprivileged:1.29-alpine
COPY infrastructure/docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY infrastructure/docker/headers.website.conf /etc/nginx/headers.conf
COPY --from=build /src/apps/website/dist /usr/share/nginx/html
EXPOSE 8080
