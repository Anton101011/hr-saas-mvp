export type ValidationFailure = {
  property: string;
  constraints?: Record<string, string>;
  children?: ValidationFailure[];
};

export type ValidationFieldError = { field: string; rules: string[] };

export function fieldErrorsFromValidation(errors: ValidationFailure[]): ValidationFieldError[] {
  const fields: ValidationFieldError[] = [];
  const visit = (failure: ValidationFailure, parent: string) => {
    const field = parent ? `${parent}.${failure.property}` : failure.property;
    const rules = Object.keys(failure.constraints ?? {}).sort();
    if (rules.length) fields.push({ field, rules });
    for (const child of failure.children ?? []) visit(child, field);
  };
  for (const error of errors) visit(error, '');
  return fields.sort((left, right) => left.field.localeCompare(right.field));
}
