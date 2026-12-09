export async function sendAlert(message: string): Promise<void> {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const chat = process.env.TELEGRAM_CHAT_ID?.trim();
  if (!token || !chat) {
    console.log(`alert (not configured): ${message}`);
    return;
  }
  try {
    const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        chat_id: chat,
        text: `Weir: ${message}`,
        disable_web_page_preview: true,
      }),
    });
    if (!response.ok) {
      const body = await response.text();
      console.error(`telegram alert failed: ${response.status} ${body.slice(0, 200)}`);
    }
  } catch (error) {
    console.error(
      `telegram alert failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}