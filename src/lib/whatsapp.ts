type TemplateParameter = { type: "text"; text: string };

export async function sendWhatsAppTemplate(input: {
  phone: string;
  templateName: string;
  language?: string;
  parameters: string[];
}) {
  if (!/^[a-z0-9_]{1,512}$/.test(input.templateName)) {
    throw new Error("An approved WhatsApp template name is required.");
  }
  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const apiVersion = process.env.WHATSAPP_API_VERSION;
  if (!accessToken || !phoneNumberId || !apiVersion) {
    throw new Error("WhatsApp Cloud API is not configured.");
  }
  if (!/^v\d+\.\d+$/.test(apiVersion)) {
    throw new Error("WHATSAPP_API_VERSION must be a Graph API version such as vXX.X.");
  }

  const response = await fetch(`https://graph.facebook.com/${apiVersion}/${phoneNumberId}/messages`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: input.phone.replace(/\D/g, ""),
      type: "template",
      template: {
        name: input.templateName,
        language: { code: input.language ?? process.env.WHATSAPP_TEMPLATE_LANGUAGE ?? "tr" },
        components: input.parameters.length
          ? [{
              type: "body",
              parameters: input.parameters.map<TemplateParameter>((text) => ({ type: "text", text })),
            }]
          : undefined,
      },
    }),
    signal: AbortSignal.timeout(10_000),
  });
  const result: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(`WhatsApp Cloud API rejected the message (HTTP ${response.status}).`);
  }

  const messageId = typeof result === "object" && result !== null
    && "messages" in result && Array.isArray(result.messages)
    && typeof result.messages[0]?.id === "string"
    ? result.messages[0].id
    : null;
  if (!messageId) throw new Error("WhatsApp Cloud API did not return a message reference.");
  return messageId;
}

export function getWhatsAppTemplate(name: string) {
  const template = process.env[name];
  if (!template || !/^[a-z0-9_]{1,512}$/.test(template)) {
    throw new Error(`${name} must be configured with an approved WhatsApp template name.`);
  }
  return template;
}

export function getNotificationTemplateName(notificationType: string | null) {
  if (notificationType?.startsWith("waitlist_offer:")) return process.env.WHATSAPP_WAITLIST_TEMPLATE_NAME;
  if (notificationType === "appointment_reminder") return process.env.WHATSAPP_REMINDER_TEMPLATE_NAME;
  if (notificationType === "staff_booking") return process.env.WHATSAPP_STAFF_BOOKING_TEMPLATE_NAME;
  if (notificationType?.startsWith("appointment_")) return process.env.WHATSAPP_UPDATE_TEMPLATE_NAME;
  return process.env.WHATSAPP_CONFIRMATION_TEMPLATE_NAME;
}
