# Критика спецификации authored relationship writes — круг 3

Проверены `docs/plan/lc4m-58/spec.md` @ `2c1fb9a`, база `adb4cdf` (0.20.0), feasibility, обе критики каждого из первых двух кругов, полная история `lc4m-58`, оба решения владельца и девять исходных карточек. Skein проверен реальными вызовами с project `lc4m`; ветка комментариев головной задачи прочитана целиком без усечения. Публичные руководства и код базы сверены с LikeC4 1.60.0 через Context7 и установленный языковой сервер. Изменения от базы до проверяемого коммита затрагивают только документы задачи. Статическое ревью, без запуска тестов и без изменения кода.

## Находки

Нет. Новых противоречий, неполного закрытия обязательных замечаний и дефектов, вызванных последней правкой, не выявлено.

## Сверка обязательных исправлений

1. **US-2 / US-3 / INV-4 / SC-002 / SC-003 — пустой и содержательный rewritten `extend`.** Требования теперь различают authored membership, фактический вклад native builder и диагностику валидатора. Содержательный блок обязан совпасть в builder без applicability warning; опустевший блок сохраняется в `extendedBy`, сохраняет authored match, не даёт вклада и не вызывает warning. Это соответствует pinned `parseExtendRelation`, `buildModelData` и `extendRelationChecks`: парсер отбрасывает пустой вклад, а валидатор независимо проверяет заголовок. Унаследованный title и независимая правка без переписывания блока также разведены корректно.

2. **US-6 / SC-006 — полный набор deployment-кандидатов и read-only.** Исходный reader-visible набор и его порядок сохраняются, включая read-only отношения; отсутствие адреса по-прежнему требует одного точного совпадения среди всех. Каждый candidate содержит переиспользуемый `address` и явный `editable`; round-trip идентифицирует физическое совпадение, но запись требует editable candidate. Повторный read-only адрес отклоняется на `address.file` без перехода к соседу. Acceptance прямо покрывает смешанный editable/read-only случай, update и removal.

3. **US-6 / Clarifications / FOR-PLAN — flat и bound адреса.** Для bound заданы workspace-relative ключи, host separators, slash в выдаче и запрет абсолютных или выходящих за корень путей. Для flat задана существующая виртуальная нормализация обоих separators, корневое обрезание `..` и канонические примеры. Коллизии отклоняются до выбора; существующие read file fields не меняются. Ошибки разделены между `address.file` и `address.occurrence`, staged batch state и запрет поиска в другом файле закреплены. Проверка stderr с пробелами и повторный ввод emitted JSON key вынесены в плановые проверки.

4. **Contract / SC-003 — `kindForm`, заголовки `extend` и вложенные ошибки.** Явная форма меняет только выбранную декларацию; spelling-only правка не трогает заголовки расширений и допускает matched read-only extension. При необходимой семантической переписке сохраняется собственная expressible форма каждого блока, с bracket fallback для недопустимой прежней формы. Невалидный dot отклоняется до merge на `kindForm` или `identity.kindForm`. Добавлены точные пути endpoint object, `.id`, `.element`, запрещённой пары и конфликтов placement; фильтры `source`, `target`, `matchKind`, `matchTitle` отделены от patch-полей.

5. **US-7 / SC-007 / feasibility — уникальность `navigateTo` при чтении и записи.** Read выбирает первую authored запись с ровно одной dynamic declaration; другие типы видов не влияют на этот выбор, а unknown или duplicate dynamic ID не скрывают позднюю уникальную ссылку. `text` и `target` берутся из одной записи. Set требует одну declaration среди всех типов и dynamic-тип, оставляет одну authored navigation; clear удаляет все. Примеры со смешанными типами, duplicate dynamic и set → cascade закрывают прежнюю неоднозначность и запрет воскрешения старой цели. Feasibility теперь отделяет нативное первое resolved значение от более строгого публичного контракта mutator.

6. **INV-4 / FOR-PLAN / SC-010 — kind `default`.** Fingerprint явно использует общий ключ для absent kind и declared kind `default`, тогда как authored kind и fallback вычисляются по финальной декларации. План обязан проверить как сохранённые, так и новые конфликтующие fingerprints при очистке `default` или другого kind. Обновление пользовательских руководств включено в shipping acceptance, поэтому прежнее упрощённое описание unkinded matching не останется нормативным после реализации.

7. **Остальной публичный контракт и feasibility.** US-1 сохраняет прежний default и определяет пустые positional literals; US-2 сохраняет собственные эффективные значения, нормализацию и fallback финального kind; US-3/US-8 закрепляют authored roles, physical bindings и запрет equal/ancestor-related пар. US-4/US-5/US-9 сохраняют placement и проверки до merge. INV-2 ограничивает атомарность staged in-memory и preflight, а SC-010 требует согласованности SDK, standalone и batch, включая поздние отказы и обновление документации. Подтверждённые ограничения native builder, validator, imported deployment descendant и empty extension отражены в feasibility без подмены эталона.

## [USER-DECISION]

Нет. Последняя правка уточняет уже выбранные продуктовые решения и не открывает новой развилки.

## ТРЕНИЕ

Нет.

## ВЕРДИКТ

READY-FOR-PLANNING. Must-fix нет.
