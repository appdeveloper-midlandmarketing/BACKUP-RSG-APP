import { TestChatbot } from './TestChatbot';

export const testChatbotPlugin = {
  name: 'test-chatbot',
  enabled: import.meta.env.VITE_TEST_CHATBOT === 'true',
  overlay: TestChatbot,
};
