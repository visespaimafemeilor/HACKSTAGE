# QueueUp: construiește PWA-ul și îl servește cu nginx.
#   docker build -t queueup .
#   docker run --rm -p 8080:80 queueup     -> http://localhost:8080

# ── 1) build ──────────────────────────────────────────────────────────────
FROM node:24-alpine AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .

# Variabilele VITE_* se „ard” în bundle la build, deci se dau ca build args.
ARG VITE_USE_MOCKS=true
ARG VITE_SUPABASE_URL=
ARG VITE_SUPABASE_ANON_KEY=
ENV VITE_USE_MOCKS=$VITE_USE_MOCKS \
    VITE_SUPABASE_URL=$VITE_SUPABASE_URL \
    VITE_SUPABASE_ANON_KEY=$VITE_SUPABASE_ANON_KEY

RUN npm run build

# ── 2) servire ────────────────────────────────────────────────────────────
FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
