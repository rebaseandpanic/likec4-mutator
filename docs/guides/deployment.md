# Deployment model

[Documentation](../README.md)

The `deployment { ... }` part of the model is read and written through workspace-level methods: ids span files, so they are not per-file operations. Nodes and instances are addressed by their LikeC4 deployment id (`prod.eu.vm1`), relationships by their endpoints.

| | Nodes | Instances | Relationships | `extend <node>` blocks |
| --- | --- | --- | --- | --- |
| Read | `getDeploymentNode`, `listDeploymentNodes`; kinds: `getSpecification().deploymentNodeKinds`, `getDeploymentNodeKind` | `getDeploymentInstance`, `listDeploymentInstances` | `listDeploymentRelationships` | `extendedBy` of a node |
| Add | `addDeploymentNode` | `addDeploymentInstance` | `addDeploymentRelationship` | `addDeploymentExtend` |
| Update (`{ changedFiles }`) | `updateDeploymentNode` | `updateDeploymentInstance` | `updateDeploymentRelationship` | — |
| Remove (`{ removedRelationships }`) | `removeDeploymentNode` | `removeDeploymentInstance` | `removeDeploymentRelationship` | `removeDeploymentExtend` |

Every write is also an `apply` operation with the same fields — see [Deployment operations](batch-mutations.md#deployment-operations).

See [Deployment writes](deployment-writes.md) for examples and [Placement and file choice](write-behavior.md#placement-and-file-choice) for the file and block selected by each write.

## Reading

### Deployment node kinds

`getSpecification()` lists the deployment node kinds (`deploymentNode <kind>`) in `deploymentNodeKinds`, in order of first declaration. The field is present only when at least one is declared, and the companion `deploymentNodeKindDetails` array contains their defaults. `getDeploymentNodeKind(kind)` returns the declaration and its defaults (`DeploymentNodeKindDefaults`), or `null` for an undeclared kind:

```
specification {
  element service
  deploymentNode environment
  deploymentNode vm {
    #infra
    title 'Virtual machine'
    technology 'Linux'
    style {
      shape rectangle
      color secondary
      opacity 40%
    }
  }
  tag infra
}
```

```typescript
mutator.getSpecification()?.deploymentNodeKinds;
// ['environment', 'vm']

mutator.getDeploymentNodeKind('vm');
// { kind: 'vm', file: 'spec.c4', sourceRange: {...}, title: 'Virtual machine', technology: 'Linux',
//   tags: ['infra'], style: { shape: 'rectangle', color: 'secondary', opacity: '40%' } }
```

- The defaults are the values LikeC4 computes for the kind: title, summary, description and technology normalized as for an element kind; tags of every comma-separated group in LikeC4's order (the last group first) without duplicates — `#a, #b` reads as `['b', 'a']`; link labels read as one line; and `style`: the kind's first `style { ... }` block, the last value of a repeated field, no theme defaults, with `opacity` and `icon` as written (see [Style values as written](#style-values-as-written)). The `fromSpecification` of a node reports the kind's tags and links as written.
- A kind declared more than once is taken as for an element kind: the last declaration of the last file in LikeC4 document order.

### Style values as written

The style of a deployment node kind, a node and an instance is reported as LikeC4 computes it (no theme defaults; size aliases such as `small` read as `sm`; a hex color inside `style { ... }` is ignored, as LikeC4 ignores it), except for two fields, which keep the form they are written in — a value the library reads is a value it can write back:

- `opacity` keeps its written spelling: `opacity 40%` reads as `'40%'`, `opacity 040%` as `'040%'` and `opacity 150%` as `'150%'`, where LikeC4 computes the numbers 40, 40 and 100 (clamped to 0…100).
- `icon` keeps relative paths (`./img/db.svg`), root-relative paths (`/img/db.svg`) and image aliases (`@/db.svg`) as written; LikeC4 resolves them to URLs. Library icons (`tech:postgresql`), `none` and absolute URLs read as LikeC4 reads them.

A relative icon path is relative to the file that declares it: a node or instance that inherits the icon of a kind or element declared in another file reports the path written there (`./img/db.svg`), which LikeC4 resolves against that other file. Copied into another file, the same text can resolve to a different URL. Root-relative paths and image aliases depend on the consumer's project — its root folder and its `imageAliases` (`@` stands for `./images` by default) — which the library does not read.

### Deployment nodes

`getDeploymentNode(id)` returns a node by its LikeC4 deployment id — the parent's id + `.` + name, e.g. `prod.vm1` — or `null`. `listDeploymentNodes({ kind?, parentId? })` lists nodes of every file in LikeC4 document order (a parent before its children); `parentId` matches direct children only.

```
// model.c4
specification {
  element service
  deploymentNode environment
  deploymentNode vm {
    #infra
    title 'Virtual machine'
    style {
      color secondary
    }
  }
  tag infra
  tag eu
}
model {
  api = service 'API'
}
deployment {
  environment prod 'Production' {
    vm vm1 {
      technology 'Ubuntu'
      instanceOf api
    }
  }
}

// regions.c4
deployment {
  extend prod.vm1 {
    #eu
    metadata {
      region 'eu-west'
    }
  }
}
```

```typescript
const vm1 = mutator.getDeploymentNode('prod.vm1')!;
vm1.title;       // 'Virtual machine' (the kind title: vm1 has no title of its own)
vm1.technology;  // 'Ubuntu'
vm1.tags;        // ['infra', 'eu']
vm1.metadata;    // { region: 'eu-west' }
vm1.style;       // { color: 'secondary' }
vm1.extendedBy;  // [{ file: 'regions.c4', sourceRange: {...}, tags: ['eu'], metadata: { region: 'eu-west' } }]
vm1.instances;   // ['prod.vm1.api']
vm1.parentId;    // 'prod'

mutator.listDeploymentNodes({ parentId: 'prod' });      // [prod.vm1]
mutator.listDeploymentNodes({ kind: 'environment' });   // [prod]
```

The effective values are LikeC4's (`DeploymentNodeInfo`):

| Property | Rule |
| --- | --- |
| `title` | own when written (`''` included, inline or in the body); else the node name. A title equal to the node name — written or by default — is replaced by the kind title when the kind has one |
| `summary`, `description`, `technology` | own (`''` included), else the kind's; summary and description are reported field by field, without the display fallback from one to the other |
| `tags` | own — or the kind's when the node has none — then those of the `extend` blocks, then the kind's appended, without duplicates |
| `links` | own — or the kind's when the node has none — then those of the `extend` blocks |
| `metadata` | own, then the `extend` blocks, merged as for elements |
| `style` | the kind's style overridden field by field by the node's own `style { ... }`; `opacity` and `icon` as written (see [Style values as written](#style-values-as-written)) |

- `extendedBy` lists every `extend <node>` block whose written path is exactly the node's id — `extend prod.vm1` extends `prod.vm1`, never another node named `vm1` — including blocks that only add children. `children` (nodes) and `instances` include those declared in `extend` bodies.
- `declared` holds the tags, links and metadata of the node's own body as written, `fromSpecification` the kind's declaration (`DeploymentNodeKindDefaults`).
- Only what LikeC4 keeps in its model is reported. A node whose kind no specification declares is left out, and with it everything below it — child nodes and instances — and every relationship with an endpoint there; so is a node declared inside an `extend` block of a node that does not exist. An id declared twice (a LikeC4 error) is listed once per declaration; `getDeploymentNode` returns the first in document order.

### Instances

`getDeploymentInstance(id)` returns an instance (`instanceOf <element>`) by its deployment id — the id of its node + `.` + name — or `null`. `listDeploymentInstances({ nodeId?, element? })` lists instances of every file in LikeC4 document order; `nodeId` matches the instances directly in that node, `element` the FQN the `instanceOf` reference resolves to (not the text as written). An instance written without a name is named after the last segment of its reference as written: `instanceOf app.api` is `api`.

`instanceOf` uses the imports of the instance's source file. Its read result and `element` filter use `@<projectId>.<localFqn>` for an imported element. A relationship endpoint that descends through the instance reports its deployment `id` and the resolved logical `element` separately. A deployment relationship must address a deployment node or instance, including an element reached through that instance.

```
specification {
  element service
  deploymentNode vm
  tag backend
  tag replica
}
model {
  api = service 'API' {
    #backend
    summary 'Public API'
    technology 'Go'
    metadata {
      owner 'team-a'
    }
    style {
      shape browser
    }
  }
}
deployment {
  vm vm1 {
    instanceOf api
    replica = instanceOf api 'API replica' {
      #replica
      metadata {
        region 'eu'
      }
      style {
        color red
      }
    }
  }
}
```

```typescript
const api = mutator.getDeploymentInstance('vm1.api')!;
api.element;     // 'api'
api.title;       // 'API' (inherited)
api.technology;  // 'Go' (inherited)
api.metadata;    // { owner: 'team-a' } (inherited)

const replica = mutator.getDeploymentInstance('vm1.replica')!;
replica.title;     // 'API replica'
replica.summary;   // 'Public API' (inherited)
replica.tags;      // ['replica', 'backend']
replica.metadata;  // { region: 'eu' } — an own map replaces the element's
replica.style;     // { shape: 'browser', color: 'red' }

mutator.listDeploymentInstances({ element: 'api' });  // [vm1.api, vm1.replica]
```

The effective values are LikeC4's (`DeploymentInstanceInfo`):

| Property | Rule |
| --- | --- |
| `title` | own when written (`''` included); else the element's title |
| `summary`, `description`, `technology`, `links` | own, else the element's (as `getElement` reports it) |
| `metadata` | the own map, else the element's map — an own map replaces the element's whole map, keys are not merged |
| `tags` | own, then the element's, without duplicates |
| `style` | the element's style (its kind's style overridden by its own) overridden field by field by the instance's own `style { ... }`; `opacity` and `icon` as written (see [Style values as written](#style-values-as-written)) |

- Three documented differences from LikeC4's computed values: summary and description are inherited field by field — LikeC4 shows the description as the summary (and the reverse) when only one of them is set, the library does not; no technology is derived from an icon (LikeC4's `inferTechnologyFromIcon`, on by default), as for elements; and style `opacity` and `icon` keep their written form, also when inherited from the element (see [Style values as written](#style-values-as-written)).

```
// model/shop.c4
specification {
  element store
  deploymentNode vm
}
model {
  db = store 'Database' {
    description 'Primary store'
    icon tech:postgresql
  }
  files = store 'Files' {
    icon ./img/files.svg
  }
}

// deployment.c4
deployment {
  vm vm1 {
    instanceOf db
    instanceOf files
  }
}
```

```typescript
const db = mutator.getDeploymentInstance('vm1.db')!;
db.description;  // 'Primary store'
db.summary;      // undefined — LikeC4 shows 'Primary store' as the summary too
db.technology;   // undefined — LikeC4 derives 'Postgresql' from the icon

mutator.getDeploymentInstance('vm1.files')!.style;
// { icon: './img/files.svg' } — relative to model/shop.c4, where LikeC4 resolves it;
// written as is into deployment.c4 it would point into the folder of deployment.c4
```
- An instance whose `instanceOf` reference does not resolve is not reported, as LikeC4 drops it. Instances cannot be extended; `declared` holds the tags, links and metadata of the instance's own body as written.

### Deployment relationships

`listDeploymentRelationships({ source?, target?, kind? })` lists the relationships of the deployment model in LikeC4 document order; `getRelationships()` keeps returning the logical model only. Each endpoint is `{ id, element? }`: the deployment id of a node or instance, plus the element FQN when the endpoint steps into the element of an instance (`vm1.db.replLog`). A `source` / `target` filter by an instance id also matches endpoints that step into its element.

```
specification {
  element service
  deploymentNode vm
  relationship replicates {
    #data
    technology 'TCP'
    line dotted
  }
  tag data
}
model {
  db = service {
    replLog = service
  }
}
deployment {
  vm vm1 {
    instanceOf db
  }
  vm vm2 {
    instanceOf db
    -> vm1 'heartbeat'
  }
  vm2.db -[replicates]-> vm1.db.replLog 'streams WAL'
  vm1.db <-> vm2.db 'sync'
}
```

```typescript
mutator.listDeploymentRelationships();
// [
//   { source: { id: 'vm2' }, target: { id: 'vm1' }, bidirectional: false, title: 'heartbeat', ... },
//   { source: { id: 'vm2.db' }, target: { id: 'vm1.db', element: 'db.replLog' }, kind: 'replicates',
//     bidirectional: false, title: 'streams WAL', technology: 'TCP', tags: ['data'], style: { line: 'dotted' }, ... },
//   { source: { id: 'vm1.db' }, target: { id: 'vm2.db' }, bidirectional: true, title: 'sync', style: { tail: 'normal' }, ... },
// ]
mutator.listDeploymentRelationships({ target: 'vm1.db' });   // ['streams WAL']
```

The effective values are LikeC4's (`DeploymentRelationshipInfo`):

| Property | Rule |
| --- | --- |
| `source` | as written; for a relationship written without a source (`-> vm1`), the enclosing node or instance |
| `kind` | `-[kind]->`, `-[kind]<->` or `.kind`, as written |
| `title` | own (after the target, else in the body), else the kind's; an empty one is no title |
| `description` | the body `description`, else the kind's. A description or technology written on the relation line is ignored, as LikeC4 ignores it |
| `technology` | the body `technology` when non-empty, else the kind's |
| `tags` | the kind's, then the tags written on the relation line — or, when there are none there, those of the body — without duplicates |
| `links` | own, else the kind's |
| `metadata` | the first `metadata { ... }` block |
| `style` | the kind's style overridden field by field by the own `style { ... }`. A bidirectional relationship always has a `tail`, as LikeC4 computes it: the one written, else the `head`, else `'normal'` |

- A relationship whose source or target does not resolve (an unknown or ambiguous name), or resolves to a node or instance LikeC4 leaves out of its model, is not listed, as LikeC4 drops it. Deployment relationships cannot be extended.
- `declared` holds the tags, links and metadata written in the relationship, `fromSpecification` the kind's declaration with its style.
