import { CommonModule } from '@angular/common';
import { NgModule } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterModule, Routes } from '@angular/router';
import { MaterialModule } from 'src/app/modules/material.module';
import { SharedModule } from 'src/app/components/shared/shared.module';
import { NoResultsMessageComponent } from 'src/app/components/no-results-message/no-results-message.component';
import { PageToolbarComponent } from 'src/app/components/shared/page-toolbar/page-toolbar.component';
import { LvLoadErrorComponent } from 'src/app/components/load-error/load-error.component';
import { FamilyTreesComponent } from './family-trees.component';
import { FamilyTreesIndexComponent } from './family-trees-index.component';
import { FamilyChartComponent } from './family-chart.component';
import { FamilyPanelComponent } from './family-panel.component';
import { FamilyTreeNodeComponent } from './family-tree-node.component';

const routes: Routes = [
  {
    path: '',
    component: FamilyTreesIndexComponent,
  },
  {
    path: ':slug',
    component: FamilyTreesComponent,
  },
];

@NgModule({
  declarations: [FamilyTreesComponent, FamilyTreesIndexComponent, FamilyChartComponent, FamilyTreeNodeComponent, FamilyPanelComponent],
  imports: [CommonModule, FormsModule, MaterialModule, SharedModule, NoResultsMessageComponent, PageToolbarComponent, LvLoadErrorComponent, RouterModule.forChild(routes)],
})
export class FamilyTreesModule {}
