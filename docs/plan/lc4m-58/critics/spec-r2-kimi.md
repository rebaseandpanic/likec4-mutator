# Критика спецификации authored relationship writes — круг 2

Проверены `docs/plan/lc4m-58/spec.md` на коммите `a2becbe`, база `adb4cdf`, обе критики первого круга и полная история решений головной `lc4m-58`. Изменения базы до проверяемого коммита затрагивают только документы задачи, поэтому ссылки на исходники относятся к назначенной базе. Грамматика и семантика LikeC4 1.60.0 сверены через Context7 и tagged-источники языкового сервера. Это статическое ревью; тесты не запускались.

## Находки

Нет. Новых противоречий и неполного закрытия обязательных замечаний не выявлено.

## Сверка обязательных исправлений

1. **US-1 / SC-001 — позиционный префикс и пустые значения.** Теперь явно определены порядок title → description → technology, обязательные предшественники, обычные и пустые литералы, отказ на поле запрошенного placement, явная запись пустого body-значения, tags-only header и прежнее поведение запросов без placement. Это соответствует вложенным optional-группам грамматики и устраняет конфликт с прежней нормализацией пустых строк.

2. **US-2 / INV-5 / SC-002 — собственный текст и финальный kind.** Сохраняются эффективные собственные значения и их нормализация, а не унаследованные значения старого kind. Отдельно закреплены проигрывающий пустой inline description, выигрывающая пустая technology, приоритет явного соседнего patch и fallback финального kind. Это совпадает с `parseBaseProps` и `MergedSpecification.toModelRelation` LikeC4 1.60.0. Минимальный срез неэффективного deployment-суффикса и запрет его переноса в body также зафиксированы.

3. **US-3 / US-8 / SC-003 / SC-008 — роли и итоговая пара.** `identity.source` и `identity.target` привязаны к авторским сторонам при обратном bidirectional-селекторе. Обе модели отклоняют совпадающие и ancestor-related концы; deployment сравнивает именно deployment IDs независимо от element descendants. Property-only patch явно сохраняет выпущенный путь валидации.

4. **Contract / SC-003 / SC-008 — kind и connector.** Каждый ненулевой финальный kind identity-patch обязан разрешаться в объявленный relationship kind, с отказом на `identity.kind`; `null` остаётся очисткой. Определены bracket по умолчанию при добавлении kind к unkinded connector, замена dot при переходе к bidirectional, unkinded bracket и отказ невалидного dot до возможного merge.

5. **US-3 / INV-4 / SC-002 — полная применимость logical extend.** Проверка требуется по физической декларации и authored block в каждом проекте, читающем изменённые файлы, включая потребителей общих файлов через `include.paths`. Отдельно учтены пустые адресуемые блоки, неизменная membership остальных связей и запрет неявного приобретения нового extension. Для каждого переписываемого блока требуются одновременно native builder match и отсутствие applicability warning. Независимая правка без переписывания и прежний non-null retitle сохраняют свои контракты.

6. **US-5 / US-8 / SC-005 / SC-008 — deployment reader и физические концы.** Владелец nested add обязан быть уникальной редактируемой декларацией, представленной reader; новая связь и оба конца identity-patch обязаны остаться видимыми в reader. Physical provider и descendant binding проверяются отдельно. Для imported logical descendant через local instance эталоном названы authored linking и чтение mutator, без требования полной native layout computation.

7. **US-6 / SC-006 — воспроизводимый адрес и ошибка.** Начальный набор совпадений совпадает с выпущенным reader-selector, включая effective title и reversed bidirectional pairs. Определены фильтрация одним файлом, 1-based source order, структура `InvalidWriteError.candidates[*].address`, вывод адресов standalone/apply, round-trip и отказ без поиска в другом файле. Bound workspace-relative и flat virtual normalization, separators, dot segments, collisions, вложенные поля ошибок и staged batch state определены согласованно.

8. **US-7 / SC-007 — navigation.** `text` и `target` читаются из одной записи; выбирается первая однозначно разрешённая dynamic-цель, иначе первая authored-запись с `target: null`. Set требует единственную декларацию ID среди всех типов видов и dynamic-тип, оставляет одну authored navigation; clear удаляет все. Последовательность set → cascade не может воскресить старую цель. Путь отказа `navigateTo` задан.

9. **US-4 / US-5 / US-9 — placement и приоритет проверок.** Таблица различает omitted placement, explicit `top` с `file`, `nested` без `file`/`extend` и выпущенный explicit-source extend. Для logical extension проверки direction, resolved kind и destination endpoints предшествуют выбору create/merge; новый dot-блок обязан пройти builder и validator, а merge сохраняет прежний header.

10. **INV-2 / INV-6 / SC-010 — граница apply.** Атомарность ограничена staged in-memory edits, проверками и output preflight; последовательная файловая запись сохраняет выпущенный контракт. Batch продолжает видеть предыдущие успешные relation/view/kind mutations, а поздний отказ не публикует destinations и success lines. Вложенные пути и префикс `mutations[i].` закреплены.

## Совместимость

Сохранены released layout и empty-value handling без placement, bracket defaults, property-only validation, non-null retitle, explicit deployment-extension ADD, read-only правила, существующие success shapes и filesystem error contract. Расширения ограничены заявленными SDK, standalone CLI и apply; новых продуктовых развилок не требуется.

## [USER-DECISION]

Нет.

## ТРЕНИЕ

Нет.

## ВЕРДИКТ

READY-FOR-PLANNING. Must-fix нет.
