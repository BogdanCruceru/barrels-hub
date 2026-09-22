# Client Web engineering guidance

- Ant Design `6.5.0` is the preferred UI component library for new Web controls, forms and reusable interface elements. Reuse existing shared components before creating new ones; do not convert stable existing UI or add another UI library without a concrete approved need.
- Use the shared `TaskDeadlinePicker` for compatible editable date-time inputs. Preserve Client branding, existing validation and authorization, API payloads, browser-local-to-UTC conversion, explicit OK/cancel behavior, clear/reset semantics and exact non-grid minute values. Use `minuteStep=5` by default and `minuteStep=1` where one-minute precision is required.
