import { connectRabbitMQ } from "./consumers/consumer.js";
import { startNotificationConsumer, receivedEvents } from "./routes/notification.js";
import express from "express";

// Small read-only API so the demo frontend can show what the consumer received
const app = express();

app.get("/notification/events", (req, res) => {
    res.json(receivedEvents);
});

async function start() {
    try {
        await connectRabbitMQ();
        console.log("RabbitMQ connected");
    } catch (err) {
        console.error("Failed to connect to RabbitMQ:", err);
        process.exit(1);
    }

    try {
        await startNotificationConsumer();
        console.log("Notification consumer started");
    } catch (err) {
        console.error("Failed to start notification consumer:", err);
        process.exit(1);
    }

    const PORT = process.env.PORT || 3003;
    app.listen(PORT, () => console.log(`Notification API on port ${PORT}`));

    console.log("Notification service started");
}

start();
