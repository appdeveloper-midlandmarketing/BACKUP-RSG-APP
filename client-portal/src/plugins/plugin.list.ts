import { testChatbotPlugin } from './test-chatbot';

const plugins = [testChatbotPlugin];
export const pluginOverlays = plugins.flatMap(plugin =>
  plugin.enabled ? [{ name: plugin.name, Component: plugin.overlay }] : [],
);
