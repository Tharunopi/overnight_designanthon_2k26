FROM node:22-alpine AS builder

WORKDIR /app

COPY packages/shared-types /app/packages/shared-types
COPY apps/web/package.json apps/web/package-lock.json* /app/apps/web/

WORKDIR /app/apps/web
RUN npm install

COPY apps/web /app/apps/web

ARG VITE_API_BASE_URL=http://localhost:8000/api/v1
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL

RUN npm run build

FROM nginx:1.27-alpine

COPY infrastructure/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/apps/web/dist /usr/share/nginx/html

EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
