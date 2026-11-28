import { useMutation } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { changeOrderEmployee } from "../api/admin";
import type { Order } from "../lib/types";
import Modal from "./Modal";

type EmployeeOption = {
  telegram_id: number;
  display_name?: string | null;
  phone?: string | null;
};

function employeeLabel(employee: EmployeeOption) {
  return (
    [employee.display_name, employee.phone].filter(Boolean).join(" · ") ||
    `TG ${employee.telegram_id}`
  );
}

export default function OrderChangeEmployeeModal({
  open,
  order,
  employees,
  onClose,
  onSaved,
}: {
  open: boolean;
  order: Order | null;
  employees: EmployeeOption[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [telegramId, setTelegramId] = useState("");
  const [formError, setFormError] = useState("");

  useEffect(() => {
    if (!open) return;
    setTelegramId(order?.telegram_id != null ? String(order.telegram_id) : "");
    setFormError("");
  }, [open, order?.id, order?.telegram_id]);

  const saveMutation = useMutation({
    mutationFn: () => {
      if (!order) throw new Error("Заказ не найден.");
      return changeOrderEmployee(order.id, { telegram_id: Number(telegramId) });
    },
    onSuccess: () => onSaved(),
    onError: (error: Error) => setFormError(error.message),
  });

  return (
    <Modal open={open} title="Сменить сотрудника" onClose={onClose}>
      {!order ? (
        <p className="empty-state">Заказ не найден.</p>
      ) : !employees.length ? (
        <p className="empty-state">Нет сотрудников с привязанным Telegram.</p>
      ) : (
        <form
          className="stack-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (!telegramId) {
              setFormError("Выберите сотрудника.");
              return;
            }
            setFormError("");
            saveMutation.mutate();
          }}
        >
          <p>
            Заказ: <strong>{order.id}</strong>
          </p>
          <label>
            Сотрудник
            <select
              required
              value={telegramId}
              onChange={(event) => setTelegramId(event.target.value)}
            >
              <option value="">Выберите сотрудника</option>
              {employees.map((employee) => (
                <option key={employee.telegram_id} value={employee.telegram_id}>
                  {employeeLabel(employee)}
                </option>
              ))}
            </select>
          </label>
          {formError ? <p className="message error">{formError}</p> : null}
          <div className="form-actions">
            <button type="button" className="btn-secondary" onClick={onClose}>
              Отмена
            </button>
            <button type="submit" className="btn-primary" disabled={saveMutation.isPending}>
              Сохранить
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
