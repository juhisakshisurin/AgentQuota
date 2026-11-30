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
