import {
    getRabbitMQChannel,
    QUEUE_NAME
} from "../consumers/consumer.js";

interface PaymentSucceededEvent {
    payment_id: string
    order_id: string
    amount: string
    status: string
}

// In-memory log of the events this consumer received (read by GET /notification/events)
export const receivedEvents: {
    received_at: string
    consumer: string
    routing_key: string
    payload: PaymentSucceededEvent
}[] = []

export async function startNotificationConsumer() {
    const channel = getRabbitMQChannel()

    console.log('Starting notification consumer...')
    console.log('Queue:', QUEUE_NAME)

    await channel.consume(
        QUEUE_NAME,
        async (message) => {
            if (!message) return

            try {
                const event = JSON.parse(
                    message.content.toString()
                ) as PaymentSucceededEvent

                console.log('Received payment.succeeded:', event)

                await handlePaymentSucceeded(event)

                receivedEvents.unshift({
                    received_at: new Date().toISOString(),
                    consumer: 'notification-service',
                    routing_key: message.fields.routingKey,
                    payload: event
                })
                receivedEvents.length = Math.min(receivedEvents.length, 50)

                channel.ack(message)

            } catch (err) {
                console.error(
                    'Failed to process notification events:',
                    err
                )

                channel.nack(
                    message,
                    false,
                    true
                )
            }
        }
    )

    console.log(`Listening on ${QUEUE_NAME}`)
}

async function handlePaymentSucceeded(
    event: PaymentSucceededEvent
) {
    console.log(`\n----------------------------------------`)
    console.log(`[MOCK EMAIL SENT] 📧`)
    console.log(`To User for Order ID: ${event.order_id}`)
    console.log(`Payment ID: ${event.payment_id}`)
    console.log(`Amount Charged: $${event.amount}`)
    console.log(`Status: ${event.status}`)
    console.log(`----------------------------------------\n`)
}
