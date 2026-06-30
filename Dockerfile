# Stage 1: build the Vite frontend
FROM node:22-alpine AS frontend
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ .
RUN npm run build

# Stage 2: compile the Go binary with embedded assets
FROM golang:1.24-alpine AS build
WORKDIR /app
COPY go.mod go.sum ./
RUN go mod download
COPY . .
# Bring in the built frontend so the embed directive finds frontend/dist
COPY --from=frontend /app/frontend/dist ./frontend/dist
RUN go build -o agility-ring-planner .

# Stage 3: minimal runtime image — just the binary (all assets are embedded)
FROM alpine:3.21
WORKDIR /app
COPY --from=build /app/agility-ring-planner .
EXPOSE 8080
CMD ["./agility-ring-planner"]
