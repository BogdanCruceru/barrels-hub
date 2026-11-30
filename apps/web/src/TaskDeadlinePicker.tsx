import dayjs, { type Dayjs } from "dayjs";
import { DatePicker } from "antd";
import { useEffect, useRef, useState, type ReactNode } from "react";

export interface TaskDeadlineParts {
  date: string;
  hour: string;
  minute: string;
}

export function toDateTimeIso(dateValue: string, hourValue: string, minuteValue: string): string | undefined {
  if (!dateValue || !hourValue || !minuteValue) return undefined;
  const date = new Date(`${dateValue}T${hourValue}:${minuteValue}`);
  if (Number.isNaN(date.getTime())) return undefined;
  return date.toISOString();
}

export function toTaskDeadlineIso(dateValue: string, hourValue: string, minuteValue: string): string | undefined {
  const dueAt = toDateTimeIso(dateValue, hourValue, minuteValue);
  return dueAt && Date.parse(dueAt) > Date.now() ? dueAt : undefined;
}

interface TaskDeadlinePickerProps {
  "aria-describedby"?: string;
  disabled?: boolean;
  minuteStep?: 1 | 5;
  onClear(): void;
  onConfirm(value: TaskDeadlineParts): void;
  status?: "error";
  value: TaskDeadlineParts;
}

const deadlineDisplayFormat = "DD.MM.YYYY HH:mm";
type PickerValue = Dayjs | Dayjs[] | null | undefined;

function renderDeadlinePanel(panel: ReactNode): ReactNode {
  return (
    <div className="assignment-deadline-panel">
      <div className="assignment-deadline-time-labels" aria-label="Etichete timp">
        <span className="assignment-deadline-time-label">Oră</span>
        <span className="assignment-deadline-time-label">Min.</span>
      </div>
      {panel}
    </div>
  );
}

function toDayjs(value: TaskDeadlineParts): Dayjs | null {
  if (!value.date || !value.hour || !value.minute) return null;
  const parsed = dayjs(`${value.date}T${value.hour}:${value.minute}`);
  return parsed.isValid() ? parsed : null;
}

function toParts(value: Dayjs): TaskDeadlineParts {
  return {
    date: value.format("YYYY-MM-DD"),
    hour: value.format("HH"),
    minute: value.format("mm"),
  };
}

export function TaskDeadlinePicker({
  "aria-describedby": describedBy,
  disabled = false,
  minuteStep = 5,
  onClear,
  onConfirm,
  status,
  value,
}: TaskDeadlinePickerProps): React.JSX.Element {
  const committedValue = toDayjs(value);
  const compactPopup = typeof window !== "undefined" && (window.innerWidth <= 600 || window.innerHeight <= 480);
  const [open, setOpen] = useState(false);
  const [draftValue, setDraftValue] = useState<Dayjs | null>(committedValue);
  const confirmedRef = useRef(false);

  useEffect(() => {
    setDraftValue(committedValue);
  }, [value.date, value.hour, value.minute]);

  function handleOpenChange(nextOpen: boolean): void {
    if (nextOpen) {
      confirmedRef.current = false;
      setDraftValue(committedValue);
      setOpen(true);
      return;
    }

    if (!confirmedRef.current) {
      setDraftValue(committedValue);
    }
    confirmedRef.current = false;
    setOpen(false);
  }

  function handleDraftChange(nextValue: PickerValue): void {
    setDraftValue(Array.isArray(nextValue) ? (nextValue[0] ?? null) : (nextValue ?? null));
  }

  function handleConfirm(nextValue: PickerValue): void {
    const confirmedValue = (Array.isArray(nextValue) ? nextValue[0] : nextValue) ?? draftValue;
    if (!confirmedValue) return;
    confirmedRef.current = true;
    setDraftValue(confirmedValue);
    onConfirm(toParts(confirmedValue));
  }

  function handleClear(): void {
    confirmedRef.current = true;
    setDraftValue(null);
    onClear();
  }

  return (
    <DatePicker
      allowClear
      aria-describedby={describedBy}
      aria-invalid={status === "error" || undefined}
      className="assignment-deadline-picker"
      classNames={{ popup: { root: "assignment-deadline-popup" } }}
      disabled={disabled}
      disabledDate={(current) => current.valueOf() < dayjs().startOf("day").valueOf()}
      format={deadlineDisplayFormat}
      getPopupContainer={(trigger) => compactPopup
        ? document.body
        : trigger.parentElement ?? document.body}
      inputReadOnly
      needConfirm
      onCalendarChange={handleDraftChange}
      onChange={handleDraftChange}
      onClear={handleClear}
      onOpenChange={handleOpenChange}
      onOk={handleConfirm}
      open={open}
      panelRender={renderDeadlinePanel}
      placeholder={deadlineDisplayFormat}
      popupAlign={{
        ...(compactPopup && { offset: [0, 0] }),
        overflow: { adjustX: true, adjustY: true, shiftX: true, shiftY: true },
      }}
      showTime={{
        defaultValue: dayjs().startOf("day"),
        format: "HH:mm",
        minuteStep,
        showSecond: false,
      }}
      showNow={false}
      status={status}
      value={open ? draftValue : committedValue}
    />
  );
}
