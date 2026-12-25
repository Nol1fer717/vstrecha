# Планы Питера и пустое состояние — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Добавить независимый CRUD Питера и корректное пустое состояние списка Москвы на главной.

**Architecture:** Москва сохраняет текущие данные и интерфейсы. Питер получает отдельные DOM-атрибуты и ключи `countdownSpbCustom` / `countdownSpbDeleted`; общий toast вызывает callback последнего undo. Homepage rotation явно обрабатывает 0, 1 и 2+ активных мест.

**Tech Stack:** Статический HTML/CSS, vanilla JavaScript, pytest + Playwright.

**Spec:** `docs/superpowers/specs/2026-12-25-spb-plans-empty-state-design.md`

## Global Constraints

- Сохранить существующие ключи и поведение Москвы.
- Данные обоих городов локальны для устройства.
- Точный текст пустого состояния: «Нет планов? Нужно исправить!».
- Изменения не коммитить и не отправлять без отдельной просьбы пользователя.

## Review Focus

- 0 мест Москвы: скрыть обе rotating-строки и показать точный текст; тест Task 1.
- 1 место Москвы: показать одну строку без старого второго пункта; тест Task 1.
- Повторное имя в Питере: показать ошибку и не создавать запись; тест Task 2.
- Undo Питера после пользовательского и встроенного удаления: восстановить запись; тест Task 2.
- Перезагрузка: сохранить добавления и удаления независимо для городов; тесты Tasks 1–2.

### Task 1: Пустое состояние главной

**Files:**
- Modify: `countdown/plans.js`, `countdown/v2-midnight.html`, `countdown/vstrecha.css`
- Test: `tests/e2e/test_site.py`

**Interfaces:**
- Produces: `[data-side-plans-empty]`; `render()` в `setupSidePlansRotation()` обрабатывает 0/1/2+ элемента.

- [ ] Написать `test_side_plans_empty_state_when_all_plans_deleted`: установить все встроенные id в `countdownPlanDeleted`, открыть главную, проверить текст и скрытые `[data-side-plan]`.
- [ ] Запустить тест и увидеть FAIL: `data-side-plans-empty` отсутствует.
- [ ] Добавить кнопку пустого состояния и ветки render для 0/1/2+; CSS для сообщения.
- [ ] Запустить новый тест и существующие side-plan тесты — PASS.

### Task 2: CRUD Питера

**Files:**
- Modify: `countdown/plans.js`, `countdown/v2-midnight.html`, `countdown/vstrecha.css`
- Docs: `README.md`, `PRODUCT.md`, `GLOSSARY.md`, `DESIGN.md`, `docs/*`, `.impeccable/design.json`
- Test: `tests/e2e/test_site.py`

**Interfaces:**
- Consumes: `createPlanElement`-подход, `readArray`, `writeArray`, общий toast.
- Produces: `[data-spb-item]`, `[data-spb-delete]`, `[data-spb-add-form]`; `deleteSpbPlan(id)`, `undoSpbDelete()`, `addSpbPlan(form)`.

- [ ] Написать failing e2e-тесты: добавить «Планетарий», перезагрузить, удалить, undo, удалить и перезагрузить; встроенный `spb-console` удалить/восстановить; дубликат отклонить.
- [ ] Запустить тесты и увидеть FAIL из-за отсутствия `[data-spb-add-form]`.
- [ ] Заменить `.spb-note` секцией Питера с двумя встроенными пунктами, формой и независимым списком; реализовать хранение, CRUD и callback-based undo.
- [ ] Запустить новые тесты и всю `pytest` — PASS.
- [ ] Обновить документацию и design fingerprint; проверить мобильный рендер Питера, toast и пустого состояния.
