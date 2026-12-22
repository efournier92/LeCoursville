import { Component, EventEmitter, Input, Output, ChangeDetectionStrategy } from '@angular/core';
import { FamilyPerson } from 'src/app/services/family-trees.service';
import { unitMatcher } from '../shared/tree-filter';
import { shortName } from '../shared/person-name';
import { personName, TreeNode } from './family-tree.model';

@Component({
  selector: 'app-family-tree-node',
  templateUrl: './family-tree-node.component.html',
  styleUrls: ['./family-tree-node.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
})
export class FamilyTreeNodeComponent {
  @Input() node!: TreeNode;
  @Input() depth = 0;
  @Input() search = '';
  @Input() selectedId: string | null = null;
  @Output() select = new EventEmitter<string>();
  @Output() navigate = new EventEmitter<string>();

  personName = personName;
  shortName = shortName;

  subtreeMatches(node: TreeNode): boolean {
    return unitMatcher(this.search, personName)(node);
  }

  visibleChildren(): TreeNode[] {
    return this.node.children.filter(child => this.subtreeMatches(child));
  }

  isPinned(): boolean {
    return this.selectedId === this.node.person.id
      || this.node.spouses.some(spouse => spouse.id === this.selectedId);
  }

  onSelect(person: FamilyPerson): void {
    this.select.emit(person.id);
  }

  onKeydown(event: KeyboardEvent, person: FamilyPerson): void {
    if (!['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'].includes(event.key)) {
      return;
    }
    const units = Array.from(document.querySelectorAll<HTMLButtonElement>('.family-chart [data-person]'));
    const index = units.findIndex(unit => unit.dataset['person'] === person.id);
    if (index === -1) {
      return;
    }
    const forward = event.key === 'ArrowRight' || event.key === 'ArrowDown';
    const target = forward
      ? (index + 1) % units.length
      : (index - 1 + units.length) % units.length;
    event.preventDefault();
    units[target].focus();
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      this.navigate.emit(units[target].dataset['person'] || '');
    }
  }
}
