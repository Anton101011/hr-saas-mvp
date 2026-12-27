import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';

type RequestWithId = { requestId?: string };

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('ApiError');
  catch(error: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const request = http.getRequest<RequestWithId>();
    const response = http.getResponse<{ status(code: number): { json(body: unknown): void } }>();
    const databaseCode = error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
    const conflict = ['P2002', 'P2003', 'P2004', 'P2034'].includes(databaseCode);
    const invalidValue = databaseCode === 'P2023';
    // body-parser rejects oversized or malformed bodies before Nest sees them; those are client errors, not 500s.
    const bodyError = !(error instanceof HttpException) && error && typeof error === 'object' && 'type' in error && typeof error.type === 'string' && error.type.startsWith('entity.') && 'status' in error && typeof error.status === 'number' && error.status >= 400 && error.status < 500 ? error as { type: string; status: number } : null;
    const status = error instanceof HttpException ? error.getStatus() : bodyError ? bodyError.status : conflict ? HttpStatus.CONFLICT : invalidValue ? HttpStatus.UNPROCESSABLE_ENTITY : HttpStatus.INTERNAL_SERVER_ERROR;
    const code = status === HttpStatus.BAD_REQUEST || status === HttpStatus.UNPROCESSABLE_ENTITY ? 'VALIDATION_ERROR'
      : status === HttpStatus.UNAUTHORIZED ? 'UNAUTHENTICATED'
        : status === HttpStatus.FORBIDDEN ? 'FORBIDDEN'
          : status === HttpStatus.NOT_FOUND ? 'NOT_FOUND'
            : status === HttpStatus.CONFLICT ? 'CONFLICT'
              : status === HttpStatus.TOO_MANY_REQUESTS ? 'RATE_LIMITED'
                : status >= HttpStatus.INTERNAL_SERVER_ERROR ? 'INTERNAL_ERROR' : 'REQUEST_ERROR';
    const responseBody = error instanceof HttpException ? error.getResponse() : undefined;
    const message = status >= HttpStatus.INTERNAL_SERVER_ERROR ? 'Internal server error'
      : typeof responseBody === 'string'
        ? responseBody
        : responseBody && typeof responseBody === 'object' && 'message' in responseBody
          ? (responseBody as { message: string | string[] }).message
          : bodyError ? (bodyError.type === 'entity.too.large' ? 'Request body too large' : 'Malformed request body') : conflict ? 'Data changed concurrently or conflicts with an existing record; refresh and retry' : invalidValue ? 'Invalid identifier or value' : 'Request failed';

    const requestId = request.requestId ?? randomUUID();
    // Unexpected failures are logged with the request id the client received, so a report can be traced; client
    // errors are not (they are expected and may carry user input).
    if (status >= HttpStatus.INTERNAL_SERVER_ERROR) this.logger.error(`request ${requestId}: ${error instanceof Error ? error.message : String(error)}`, error instanceof Error ? error.stack : undefined);
    response.status(status).json({
      statusCode: status,
      code,
      message,
      ...(responseBody && typeof responseBody === 'object' && 'fieldErrors' in responseBody && Array.isArray((responseBody as { fieldErrors?: unknown }).fieldErrors)
        ? { fieldErrors: (responseBody as { fieldErrors: unknown[] }).fieldErrors }
        : {}),
      requestId,
    });
  }
}
