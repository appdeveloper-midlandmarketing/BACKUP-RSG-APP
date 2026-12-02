import swaggerJsDoc from 'swagger-jsdoc';
import path from 'path';

const swaggerOptions: swaggerJsDoc.Options = {
  definition: {
    openapi: '3.0.0',
    info: {
      title: 'Region Security Guarding Platform API',
      version: '1.0.0',
      description:
        'RESTful API documentation for Region Security Guarding - Mobile Guard Application & Managerial Web Portal.',
      contact: {
        name: 'Region Security Guarding Engineering',
        email: 'dev@regionsecurityguarding.co.uk',
      },
    },
    servers: [
      {
        url: '/',
        description: 'Current API Server',
      },
    ],
    tags: [
      {
        name: 'Auth',
        description: 'Authentication, token refresh, password recovery, profile, and biometrics',
      },
      {
        name: 'Attendance',
        description: 'Clock in/out, geofencing, photo verification, overtime, and active duty',
      },
      {
        name: 'Patrol',
        description: 'QR checkpoint generation, HMAC signature verification, and scan logs',
      },
      {
        name: 'Shifts',
        description: 'Shift scheduling, assignment, rota, history, and Excel import/export',
      },
      {
        name: 'Welfare Check',
        description: 'Safety check timers, interval configuration, guard safety responses, and escalation',
      },
      {
        name: 'SOS',
        description: 'Emergency panic alerts, escalation queue, live guard tracking, and resolution workflow',
      },
      {
        name: 'Incidents',
        description: 'Incident reporting, photo/video attachments, review workflow, and PDF generation',
      },
      {
        name: 'Employees',
        description: 'Guard & staff management, SIA credentials, documents, and roles',
      },
      {
        name: 'Branches',
        description: 'Branch management, geofences, site locations, and audit history',
      },
      {
        name: 'Clients',
        description: 'Client company profiles, contact persons, billing, and attached branches',
      },
      {
        name: 'Alerts',
        description: 'Real-time operational alerts, missed patrols, and resolution workflow',
      },
      {
        name: 'Client Portal',
        description: 'Client self-service portal: attendance, patrol, incident viewing, and monthly reports',
      },
      {
        name: 'Client Portal Management',
        description: 'Managerial client account creation, portal credential management, and inquiry support',
      },
      {
        name: 'Leave Management',
        description: 'Guard leave applications, entitlement balances, rota clash detection, shift exclusion, manager approvals, and calendar views',
      },
      {
        name: 'System',
        description: 'System health checks and environment status',
      },
    ],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          description: 'Enter your JWT access token (Bearer <token>) to authorize protected endpoints.',
        },
      },
      schemas: {
        ApiError: {
          type: 'object',
          required: ['error'],
          properties: {
            error: {
              type: 'object',
              required: ['code', 'message'],
              properties: {
                code: {
                  type: 'string',
                  example: 'VALIDATION_ERROR',
                },
                message: {
                  type: 'string',
                  example: 'Invalid input provided',
                },
                details: {
                  type: 'object',
                  nullable: true,
                  description: 'Detailed validation issues or metadata',
                },
              },
            },
          },
        },
        SuccessResponse: {
          type: 'object',
          properties: {
            success: {
              type: 'boolean',
              example: true,
            },
            data: {
              type: 'object',
              nullable: true,
            },
          },
        },
      },
      responses: {
        BadRequest: {
          description: 'Bad Request / Validation error',
          content: {
            'application/json': {
              schema: {
                $ref: '#/components/schemas/ApiError',
              },
              example: {
                error: {
                  code: 'VALIDATION_ERROR',
                  message: 'Invalid input parameters provided',
                },
              },
            },
          },
        },
        Unauthorized: {
          description: 'Unauthorized - Missing or invalid JWT access token',
          content: {
            'application/json': {
              schema: {
                $ref: '#/components/schemas/ApiError',
              },
              example: {
                error: {
                  code: 'UNAUTHORIZED',
                  message: 'Authentication token is missing, expired, or invalid',
                },
              },
            },
          },
        },
        Forbidden: {
          description: 'Forbidden - Insufficient permissions or suspended account',
          content: {
            'application/json': {
              schema: {
                $ref: '#/components/schemas/ApiError',
              },
              example: {
                error: {
                  code: 'FORBIDDEN',
                  message: 'You do not have permission to access this resource or account is suspended',
                },
              },
            },
          },
        },
        NotFound: {
          description: 'Resource not found',
          content: {
            'application/json': {
              schema: {
                $ref: '#/components/schemas/ApiError',
              },
              example: {
                error: {
                  code: 'NOT_FOUND',
                  message: 'The requested resource was not found',
                },
              },
            },
          },
        },
        Conflict: {
          description: 'Conflict - Duplicate record or overlapping shift/assignment',
          content: {
            'application/json': {
              schema: {
                $ref: '#/components/schemas/ApiError',
              },
              example: {
                error: {
                  code: 'CONFLICT',
                  message: 'A duplicate record or overlapping schedule conflict exists',
                },
              },
            },
          },
        },
        InternalServerError: {
          description: 'Internal server error',
          content: {
            'application/json': {
              schema: {
                $ref: '#/components/schemas/ApiError',
              },
              example: {
                error: {
                  code: 'INTERNAL_ERROR',
                  message: 'An unexpected internal server error occurred',
                },
              },
            },
          },
        },
      },
    },
  },
  apis: [
    path.resolve(__dirname, '../modules/**/*.routes.{ts,js}').replace(/\\/g, '/'),
    path.resolve(__dirname, '../modules/**/*.{ts,js}').replace(/\\/g, '/'),
    path.resolve(__dirname, '../plugins/**/*.{ts,js}').replace(/\\/g, '/'),
  ],
};

const rawSpec = swaggerJsDoc(swaggerOptions);

/**
 * Enriches the Swagger specification to guarantee that:
 * 1. Every route has a tag and summary.
 * 2. Every route has request body examples.
 * 3. Every route has response examples and error codes (400, 401, 500 etc.).
 * 4. Every protected route has bearerAuth.
 */
function enrichSwaggerSpec(spec: any): any {
  const publicPaths = [
    '/health',
    '/auth/login',
    '/auth/refresh',
    '/auth/forgot-password',
    '/auth/reset-password',
    '/auth/face-login',
    '/client/auth/login',
    '/client/auth/refresh',
    '/client/auth/forgot-password',
    '/client/auth/reset-password',
  ];

  if (!spec.paths) return spec;

  for (const [pathKey, pathItem] of Object.entries(spec.paths as Record<string, any>)) {
    for (const [method, op] of Object.entries(pathItem)) {
      if (!['get', 'post', 'put', 'patch', 'delete'].includes(method)) continue;
      const operation = op as any;

      // Ensure tags
      if (!operation.tags || operation.tags.length === 0) {
        if (pathKey.startsWith('/welfare-check')) operation.tags = ['Welfare Check'];
        else if (pathKey.startsWith('/sos')) operation.tags = ['SOS'];
        else if (pathKey.startsWith('/incidents')) operation.tags = ['Incidents'];
        else if (pathKey.startsWith('/client/management')) operation.tags = ['Client Portal Management'];
        else if (pathKey.startsWith('/client')) operation.tags = ['Client Portal'];
        else if (pathKey.startsWith('/attendance')) operation.tags = ['Attendance'];
        else if (pathKey.startsWith('/patrol')) operation.tags = ['Patrol'];
        else if (pathKey.startsWith('/shifts') || pathKey.startsWith('/me/rota')) operation.tags = ['Shifts'];
        else if (pathKey.startsWith('/employees')) operation.tags = ['Employees'];
        else if (pathKey.startsWith('/branches')) operation.tags = ['Branches'];
        else if (pathKey.startsWith('/clients')) operation.tags = ['Clients'];
        else if (pathKey.startsWith('/management')) operation.tags = ['Alerts'];
        else if (pathKey.startsWith('/auth') || pathKey === '/me') operation.tags = ['Auth'];
        else if (pathKey === '/health') operation.tags = ['System'];
        else operation.tags = ['General'];
      }

      // Ensure summary
      if (!operation.summary) {
        operation.summary = `${method.toUpperCase()} ${pathKey}`;
      }

      // Ensure requestBody examples
      if (operation.requestBody && operation.requestBody.content) {
        for (const [contentType, mediaObj] of Object.entries(operation.requestBody.content as Record<string, any>)) {
          if (!mediaObj.example && (!mediaObj.examples || Object.keys(mediaObj.examples).length === 0)) {
            if (contentType === 'multipart/form-data') {
              mediaObj.example = {
                file: '(binary file data)',
              };
            } else if (contentType === 'application/json') {
              if (mediaObj.schema && mediaObj.schema.properties) {
                const sample: Record<string, any> = {};
                for (const [propName, propDef] of Object.entries(mediaObj.schema.properties as Record<string, any>)) {
                  sample[propName] =
                    propDef.example !== undefined
                      ? propDef.example
                      : propDef.default !== undefined
                      ? propDef.default
                      : propDef.type === 'string'
                      ? 'sample_string'
                      : propDef.type === 'number' || propDef.type === 'integer'
                      ? 1
                      : propDef.type === 'boolean'
                      ? true
                      : {};
                }
                mediaObj.example = sample;
              } else {
                mediaObj.example = { key: 'value' };
              }
            }
          }
        }
      }

      // Ensure responses object
      if (!operation.responses) operation.responses = {};

      // Ensure 200/201 response has content example if missing
      const successCode = Object.keys(operation.responses).find((c) => c.startsWith('2'));
      if (successCode) {
        const successRes = operation.responses[successCode];
        if (!successRes.content) {
          successRes.content = {
            'application/json': {
              schema: { $ref: '#/components/schemas/SuccessResponse' },
              example: {
                success: true,
                message: successRes.description || 'Operation successful',
              },
            },
          };
        } else if (successRes.content['application/json'] && !successRes.content['application/json'].example && !successRes.content['application/json'].schema) {
          successRes.content['application/json'].example = {
            success: true,
            data: {},
          };
        }
      }

      // Check if endpoint is public
      const isPublic = publicPaths.includes(pathKey);

      // Bearer token requirement
      if (!isPublic) {
        if (!operation.security || operation.security.length === 0) {
          operation.security = [{ bearerAuth: [] }];
        }
        if (!operation.responses['401']) {
          operation.responses['401'] = {
            $ref: '#/components/responses/Unauthorized',
          };
        }
      }

      // 400 Bad Request on write routes
      if (['post', 'put', 'patch'].includes(method) && !operation.responses['400']) {
        operation.responses['400'] = {
          $ref: '#/components/responses/BadRequest',
        };
      }

      // 500 Internal Server Error on all routes
      if (!operation.responses['500']) {
        operation.responses['500'] = {
          $ref: '#/components/responses/InternalServerError',
        };
      }
    }
  }

  return spec;
}

export const swaggerSpec = enrichSwaggerSpec(rawSpec);
