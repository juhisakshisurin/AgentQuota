"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createApp = createApp;
const express_1 = __importDefault(require("express"));
const http_1 = __importDefault(require("http"));
const cors_1 = __importDefault(require("cors"));
const socket_io_1 = require("socket.io");
const database_1 = require("./db/database");
const seed_1 = require("./db/seed");
const engine_1 = require("./scheduler/engine");
const simulator_1 = require("./simulation/simulator");
const api_1 = require("./routes/api");
const monitoringService_1 = require("./services/monitoringService");
const PORT = Number(process.env.PORT ?? 4000);
const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN ?? '*';
function createApp() {
    const app = (0, express_1.default)();
    const server = http_1.default.createServer(app);
    const io = new socket_io_1.Server(server, {
        cors: {
            origin: CLIENT_ORIGIN,
            methods: ['GET', 'POST', 'PATCH', 'DELETE'],
        },
    });
    app.use((0, cors_1.default)({ origin: CLIENT_ORIGIN }));
    app.use(express_1.default.json());
    const db = (0, database_1.getDb)();
    (0, seed_1.seedDatabase)(db, false);
    const broadcast = (event, payload) => {
        io.emit(event, payload);
    };
    const scheduler = new engine_1.SchedulerEngine(db, () => {
        broadcast('state:update', { reason: 'scheduler_tick' });
    });
    const simulator = new simulator_1.TrafficSimulator(db, scheduler, broadcast);
    // Start automatic scheduler tick
    scheduler.start();
    app.use('/api', (0, api_1.createApiRouter)(db, scheduler, simulator, broadcast));
    io.on('connection', (socket) => {
        socket.emit('state:initial', {
            overview: (0, monitoringService_1.getOverviewDashboardData)(db),
            simulation: simulator.getStatus(),
            scheduler: scheduler.getStatus(),
        });
    });
    return { app, server, io, db, scheduler, simulator };
}
if (require.main === module) {
    const { server } = createApp();
    server.listen(PORT, '0.0.0.0', () => {
        console.log(`AgentQuota Backend listening on http://localhost:${PORT}`);
    });
}
