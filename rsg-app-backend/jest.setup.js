// Global Jest setup to mock pdfkit and prevent fontkit ESM loading errors in CommonJS Jest
jest.mock('pdfkit', () => {
  return jest.fn().mockImplementation(() => {
    const handlers = {};
    const instance = {
      on: jest.fn((event, handler) => {
        if (!handlers[event]) handlers[event] = [];
        handlers[event].push(handler);
        return instance;
      }),
      fontSize: jest.fn().mockReturnThis(),
      font: jest.fn().mockReturnThis(),
      fillColor: jest.fn().mockReturnThis(),
      strokeColor: jest.fn().mockReturnThis(),
      lineWidth: jest.fn().mockReturnThis(),
      text: jest.fn().mockReturnThis(),
      moveDown: jest.fn().mockReturnThis(),
      rect: jest.fn().mockReturnThis(),
      fill: jest.fn().mockReturnThis(),
      fillAndStroke: jest.fn().mockReturnThis(),
      stroke: jest.fn().mockReturnThis(),
      moveTo: jest.fn().mockReturnThis(),
      lineTo: jest.fn().mockReturnThis(),
      image: jest.fn().mockReturnThis(),
      addPage: jest.fn().mockReturnThis(),
      y: 100,
      end: jest.fn(() => {
        if (handlers['data']) {
          handlers['data'].forEach((cb) => cb(Buffer.from('%PDF-1.4 Mock PDF Content')));
        }
        if (handlers['end']) {
          handlers['end'].forEach((cb) => cb());
        }
      }),
    };
    return instance;
  });
});
