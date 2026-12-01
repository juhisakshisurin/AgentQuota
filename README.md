# AgentQuota — Statistical API Quota Forecasting & Priority-Aware Scheduling System

## Overview
Full-stack real-time web application for the Capstone Project:
**AgentQuota: A Statistical Framework for Forecasting API Quota Exhaustion and Optimizing Priority-Aware Request Scheduling in Multi-Agent Computing Systems.**

- **Module 1**: API Request Monitoring & Statistical Analysis ($\lambda$, $E[N(t)]$, observed vs Poisson variance, peak periods)
- **Module 2**: API Quota Exhaustion Forecasting (Poisson PMF/CDF, Exponential inter-arrival PDF/CDF, burn-rate ETA, configurable threshold alerts)
- **Module 3**: Priority-Aware Request Scheduling & Optimization (Urgency + Importance scoring, FIFO tie-breaking, atomic SQLite quota allocation, deferral & resumption, FIFO vs Priority-Aware policy comparison)

## Prerequisites
- Node.js v22+ (tested on Node v24.16.0 using built-in `node:sqlite`)
- npm

## Quick Start

### 1. Start the Backend Server (Port 4000)
```bash
cd backend
npm install
npm run dev
```

### 2. Start the Frontend Dev Server (Port 5173)
In a separate terminal:
```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173` in your browser.

### 3. Run Automated Tests
```bash
cd backend
npm test
```

## Production Deployment (Render + Vercel)

### 1. Deploy the Backend on Render
1. Go to [Render](https://dashboard.render.com/) -> **New +** -> **Blueprint** (or **Web Service**).
2. Connect the `AgentQuota` GitHub repository (`render.yaml` is included at the repo root).
   - **Root Directory**: `backend`
   - **Build Command**: `npm ci --include=dev && npm run build`
   - **Start Command**: `npm start`
   - **Health Check Path**: `/api/health`
   - **Environment Variables**:
     - `NODE_VERSION=22` (required for built-in `node:sqlite`)
     - `NODE_ENV=production`
     - `CLIENT_ORIGIN=*` (later lock this down to your Vercel URL, e.g. `https://agentquota.vercel.app`)
3. Once live, verify `https://<your-render-service>.onrender.com/api/health` returns `{"status":"ok",...}`.

### 2. Deploy the Frontend on Vercel
1. Go to [Vercel](https://vercel.com/new) -> **Import Git Repository** -> select `AgentQuota`.
2. Set **Root Directory** to `frontend` (`frontend/vercel.json` configures Vite + SPA rewrites automatically).
3. Add **Environment Variables**:
   - `VITE_API_URL=https://<your-render-service>.onrender.com/api`
   - `VITE_SOCKET_URL=https://<your-render-service>.onrender.com`
4. Click **Deploy**.
5. After Vercel assigns your production URL, update `CLIENT_ORIGIN` on Render to your Vercel domain (e.g. `https://<your-app>.vercel.app`) for strict CORS.
