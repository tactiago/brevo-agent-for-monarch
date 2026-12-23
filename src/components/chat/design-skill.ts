/** Dark-theme guidance for UI the agent draws in the conversation. */
export const CHAT_DESIGN_SKILL = `When generating UI with generateSandboxedUi, match this app:

- Dark ground #131514, surface #212422, text #f3f5f3, muted text #adb5af, accent #72cf99, bars #45b777.
- System sans-serif. Body 14–16px. No gradients, glows, sparkle icons or drop shadows.
- Charts are real bars, lines or slices with labels and values. Include a short title. Use the numbers from the conversation, never invented sample data.
- Keep the drawing compact, full width, and readable on a laptop and a phone.
- Prefer inline SVG or HTML/CSS. Load a chart library from a CDN only when SVG would be worse.
- Honour prefers-reduced-motion.`;
