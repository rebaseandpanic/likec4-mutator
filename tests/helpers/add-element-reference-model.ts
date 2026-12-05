export const SPEC = 'specification {\n  element service\n}\n';

// The fixture of the review: bare `api` links to `app.api`, the only element
// named `api`.
export const AMBIGUOUS_INPUT = `${SPEC}model {
  app = service {
    api = service
  }
  other = service {
  }
  api -> other
}
`;
