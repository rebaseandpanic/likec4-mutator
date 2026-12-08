# Ревью спецификации lc4m-58, круг 2

Проверены `docs/plan/lc4m-58/spec.md` @ `a2becbe`, база `adb4cdf` (0.20.0), грамматика и исходники LikeC4 1.60.0 и два решения головной задачи. `skein_show` с `project=lc4m` вернул головную задачу, полные тексты двух решений и девять исходных карточек. Статическое ревью, без запуска тестов.

## Находки

### 1. BLOCKER · дизайн и полнота · Пустой `extend` нельзя подтвердить фактическим вкладом нативного builder

Класс — неполное закрытие `spec-r1-codex.md#3`. Место — US-3, INV-4, SC-003, уточнение о наследуемом title в `docs/plan/lc4m-58/spec.md:31,73,89,106`.

US-3 требует одновременно сохранить опустевший адресуемый блок в карте привязок и доказать нативный builder match для каждого переписываемого блока. В LikeC4 1.60.0 `parseExtendRelation` возвращает `null`, если в блоке отсутствуют tags, links и metadata. Builder перебирает только блоки, возвращённые этим парсером. В 0.20.0 `getRelationships().extendedBy` перечисляет и пустые авторские блоки. Контрпример — `extend a -> b { #tag }` и один update с `identity.target = 'c'` и `tags: []`. Заголовок обязан последовать за связью, `extendedBy` обязан сохранить блок, а нативного вклада для нового тела нет. См. `docs/guides/model.md:382–385`, `src/query/query.ts:301–311`. [Нативный парсер](https://github.com/likec4/likec4/blob/v1.60.0/packages/language-server/src/model/parser/ModelParser.ts#L137-L162) · [Нативный builder](https://github.com/likec4/likec4/blob/v1.60.0/packages/language-server/src/model/builder/buildModel.ts#L115-L149)

Последствие — совместимый составной update либо будет ошибочно отклонён, либо тесты назовут авторский блок нативным вкладом. Поправка — для оставшегося содержательного блока требовать фактический native match и отсутствие предупреждения о неприменимости. Для пустого блока требовать сохранённое авторское соответствие по тем же правилам сопоставления, нулевой нативный вклад и отсутствие этого предупреждения. Указать это в SC-003, проверяя содержательный и опустевший варианты в затронутых проектных интерпретациях. [FOR-PLAN] Для пустого блока эталоны — `extendedBy`, собственный текст блока и диагностика. Валидатор проверяет заголовок независимо от его содержимого. [Нативный валидатор](https://github.com/likec4/likec4/blob/v1.60.0/packages/language-server/src/validation/relation.ts#L114-L137)

### 2. MAJOR · дизайн и полнота · Адрес кандидата из read-only вклада обещан как воспроизводимый для записи

Класс — неполное закрытие `spec-r1-codex.md#5`. Место — Scope, US-6, строка Deployment selection и SC-006 в `docs/plan/lc4m-58/spec.md:11,43,65,92`. Связано с `spec-r1-kimi.md#3` и `spec-r1-kimi.md#4`.

US-6 начинает с полного набора выпущенного селектора и обещает `address` для каждого кандидата, успешный повторный выбор с теми же фильтрами и отказ на `address.file` для read-only файла. Reader включает `include.paths` как read-only вклад. В конфигурации с совпавшими authored связями в своём `deploy.c4` и общем read-only файле второй кандидат должен одновременно получить воспроизводимый адрес и гарантированно отказать по этому адресу. Кроме того, «ordered candidates» фиксирует счёт в каждом файле, но оставляет порядок между файлами открытым, хотя набор выпущенного reader уже имеет порядок. См. `docs/guides/library.md:150–158,173–178`, `src/mutator/mutator.ts:682–696`, `src/query/deployment-query.ts:160–178`, `src/mutator/deployment-ops.ts:462–490`.

Последствие — SDK и CLI могут по-разному исключать read-only кандидатов, обещать недоступную правку либо убрать неоднозначность старого запроса, молча выбрав единственный editable кандидат. Поправка — сохранить исходный полный набор и порядок reader, определить, что round-trip гарантирует указание на то же физическое совпадение, а успешная запись требует editable файла. В payload и stderr сделать применимость адреса для записи однозначной. Явно покрыть смешанный случай, адрес редактируемого кандидата и повторный отказ на `address.file` для read-only кандидата без перехода к соседу.

### 3. MAJOR · полнота · Канонизация адреса оставляет различный результат для входов с выходом за корень

Класс — неполное закрытие `spec-r1-kimi.md#4`. Место — US-6, Deployment selection, SC-006 и Clarifications в `docs/plan/lc4m-58/spec.md:43,65,92,104`.

Таблица задаёт разные пространства ключей для flat и bound и говорит нормализовать разделители и точки. Выпущенная нормализация для virtual document order сворачивает `/` и `\` и обрезает `..` у корня, а `workspaceKey` отвергает абсолютный либо выходящий за корень адрес и следует правилам разделителя хоста. Например, запрос `../deploy.c4` для известного `deploy.c4` может либо выбрать связь, либо дать `address.file`. Для bound входа `dir\deploy.c4` не сказано, является ли `\` разделителем на всех хостах или только на Windows. См. `src/query/workspace-index.ts:1168–1203`, `src/workspace/paths.ts:4–8,33–43`, `src/cli/encoding.ts:257–274`.

Последствие — перенос запроса SDK → standalone/apply или между хостами может выбирать другой файл или отказывать. Правка требований — определить, какие записи адреса принимаются в flat и bound, и привести ожидаемый результат для `./d.c4`, `a/../d.c4`, обратного разделителя, абсолютного пути, `../d.c4` и коллизии. Для bound сохранить границу workspace. Для flat явно привязать контракт к существующей нормализации виртуального ключа либо зафиксировать отличия адреса. Применить те же правила к выдаваемому ключу и его повторному вводу. [FOR-PLAN] Проверить формат stderr с путём, содержащим пробелы, и reuse в JSON `address`.

### 4. MAJOR · дизайн · Область явного `identity.kindForm` в заголовках `extend` не определена

Класс — неполное закрытие `spec-r1-codex.md#9`. Место — US-3, Identity connector и SC-003 в `docs/plan/lc4m-58/spec.md:31,63,89`.

Таблица задаёт независимое сохранение форм при пропуске `kindForm`. Для явно переданного значения scope определяется только через «means use brackets if kinded» и требование валидировать dot. При `{identity:{kindForm:'dot'}}` на `a -[calls]-> b 'Reads'` с совпадающим read-only `extend a -[calls]-> b 'Reads' { #tag }` общий fingerprint сохраняется. Переход скобки → dot не меняет kind или fingerprint и не требует перепривязки блока. Однако одна реализация может распространять явную форму на заголовок блока и отказать, а другая сохранять блок и успешно изменить только выбранную связь. См. `src/query/relation-node.ts:17–23`, `src/query/relation-extends.ts:72–86`, `docs/guides/model.md:371–385`. [Коннекторы LikeC4](https://github.com/likec4/likec4/blob/v1.60.0/packages/language-server/src/like-c4.langium#L232-L249)

Последствие — одно и то же сохранение физической карты может иметь противоположные результаты из-за editability или sharing. Поправка — явно ограничить запрос формы выбранной связью и определить правило формы для `extend`, заголовок которого уже требует смысловой правки. Для no-op по привязке закрепить исход с неизменённым read-only `extend`. Уточнить из того же замечания первого круга публичные пути отказа `identity.kindForm`, `identity.source.id` / `.element`, `identity.target.id` / `.element` и пути конфликтов deployment placement. Старое `file` + `extend` отказывает на `file` (`src/mutator/deployment-ops.ts:133–145`). В командной строке и apply сохранить `matchKind` / `matchTitle` как фильтры, включая совместное использование с patch `title` и `identity.kind`, см. `src/mutations-file.ts:675–694,1734–1747,1817–1825`.

### 5. MINOR · полнота · Область проверки уникальности `navigateTo` при чтении допускает два результата

Класс — неполное закрытие `spec-r1-codex.md#8`. Место — US-7, Design and feasibility, SC-007 и Clarifications в `docs/plan/lc4m-58/spec.md:47,81,93,105`.

Для set явно учитываются все типы видов. Для read «resolves unambiguously to a dynamic view» не определяет, считать ли одноимённый вид другого типа. Например, есть `dynamic view checkout`, `view checkout`, уникальный `dynamic view fallback` и authored последовательность `navigateTo checkout`, `navigateTo fallback`. Грамматика `DynamicViewRef` адресует только dynamic; существующий catalogue также ищет физическое объявление среди одного типа, а `namedView` для writes проверяет все. См. `src/query/view-resolver.ts:221–234`, `src/query/reference-catalogue.ts:644–653,664–674`, `src/mutator/view-address.ts:36–65`. [Типы ссылок LikeC4](https://github.com/likec4/likec4/blob/v1.60.0/packages/language-server/src/like-c4.langium#L302-L327)

Последствие — чтение может вернуть `checkout` либо `fallback`, и оба исхода пройдут текущий SC-007. Поправка — для read назвать набор кандидатов явно. Нативной типизации соответствует выбор `checkout` среди dynamic declarations, пропуск дубликата среди двух dynamic declarations и отказ set при дубликате любого типа. Зафиксировать пару read/set с одним и тем же смешанным примером.

### 6. MINOR · дизайн · Kind `default` и отсутствие kind совпадают для `extend`

Класс — новая. Место — US-3, Identity connector, INV-4 в `docs/plan/lc4m-58/spec.md:31,63,73`, совместимость с `docs/guides/model.md:375–377`.

Имя `default` допустимо в грамматике. В pinned LikeC4 и в 0.20.0 учёт kind в fingerprint сводит отсутствующий kind и объявленный kind `default` к одному ключу. При одинаковом title `extend a .default b 'T'` может остаться приложимым к `a -> b 'T'` после `identity.kind = null`. Испускаемый коннектор и источник inheritance при этом меняются. Выпущенный гайд утверждает, что unkinded-блок совпадает только с unkinded-связью. Основание — `src/query/relation-extends.ts:72–86`, `src/query/workspace-index.ts:437–457`. [Нативный fingerprint](https://github.com/likec4/likec4/blob/v1.60.0/packages/language-server/src/model/relationFingerprint.ts#L16-L37) · [Грамматика идентификатора LikeC4](https://github.com/likec4/likec4/blob/v1.60.0/packages/language-server/src/like-c4.langium#L1137-L1154)

Последствие — буквальное сравнение kind как написанного поля может потребовать лишней правки shared/read-only блока либо пропустить присоединение чужого блока после снятия другого kind. Поправка — требовать совпадения карты по выпущенной и нативной семантике, сохраняя различие написанного kind, fallback и приложимости `extend`. Уточнить гайд при обновлении shipping docs. [FOR-PLAN] Проверить два перехода, `default → null` с сохранённым собственным title и `other → null` при наличии подходящего блока `.default` у другого получателя.

## Сверка остальных правок

- US-1 покрывает три placements, явно поданные пустые literals, запрет разрыва префикса и прежний дефолт. US-2, INV-5 и SC-002 закрепляют приоритет собственного значения, нормализацию переносимой technology, непродвижение проигрывающего description и fallback финального kind. Это согласуется с `src/query/query.ts:262–295`, `src/mutator/relationship-ops.ts:477–511` и [нативной обработкой строк](https://github.com/likec4/likec4/blob/v1.60.0/packages/language-server/src/model/parser/Base.ts#L632-L642).
- US-3 и US-8 закрепляют авторские роли при обратном двунаправленном селекторе, исходный контейнер и проверку итоговой пары. Таблица задаёт проверку каждого ненулевого финального kind и bracket по умолчанию для бывшей unkinded-связи. US-4/5/8 сохраняют явный deployment `extend`, отличают его от declaration body и используют reader вместе с физической привязкой. Граница imported descendant соответствует `docs/guides/library.md:309–312`. [Грамматика deployment placements](https://github.com/likec4/likec4/blob/v1.60.0/packages/language-server/src/like-c4.langium#L780-L865)
- US-3, INV-4 и Clarifications включают вклад других проектов через `include.paths`, сохраняют прежний ненулевой retitle и разрешают доказуемую карту без переписывания заголовка при inherited title. US-9 отклоняет недопустимый dot до merge и сохраняет существующее написание при merge. US-7 закрывает решение о единственной записи set, удалении всех при clear и отсутствии возврата старой записи после cascade.
- INV-1/2/6 и SC-010 ограничивают атомарность apply стадиями до записи, сохраняют staged-порядок и вложенные пути. Это соответствует `src/cli/program.ts:105–145` и `docs/guides/batch-mutations.md:414`. [FOR-PLAN] На базе SC-010 проверить поздний `address.occurrence` после операции, меняющей набор совпадений, и оба режима назначения.

## ТРЕНИЕ

Абзац feasibility про «first resolved target» описывает нативный парсер. US-7 добавляет гарантию однозначности, которой сам факт нативного связывания не доказывает. Для SC-007 эталоном нужен явно определённый публичный результат чтения из требования № 5. [Нативное чтение navigation](https://github.com/likec4/likec4/blob/v1.60.0/packages/language-server/src/model/parser/ModelParser.ts#L191-L219)

## ВЕРДИКТ NOT-READY

1. Согласовать критерии для пустого и содержательного rewritten `extend` с поведением native parser, builder и validator.
2. Закрепить полный список deployment-кандидатов, применимость read-only адресов и детерминированную нормализацию в SDK, standalone и apply.
3. Определить действие явного `identity.kindForm` на заголовки `extend` и публичные пути новых отказов.
4. Зафиксировать множество кандидатов для однозначности `navigateTo` в read и пример с одноимёнными видами разных типов.
5. Учесть совпадение `default` и отсутствующего kind при проверке карты приложимости и обновлении пользовательского контракта.
