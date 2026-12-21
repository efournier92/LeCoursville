import { Component, OnDestroy, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { MatDialog } from '@angular/material/dialog';
import { Subscription } from 'rxjs';
import { skip } from 'rxjs/operators';
import { MediaConstants } from 'src/app/constants/media-constants';
import { UploadableMedia } from 'src/app/models/media/media';
import { AdminMediaFormDialogComponent } from 'src/app/components/admin-media-form-dialog/admin-media-form-dialog.component';
import { JsonService } from 'src/app/services/json.service';
import { JsonValidationResponse } from 'src/app/models/json-validation-response';
import { AudioAlbum } from 'src/app/models/media/audio-album';

type MediaSection = 'video' | 'audio' | 'photo-albums';

@Component({
    selector: 'app-admin-media',
    templateUrl: './admin-media.component.html',
    styleUrls: ['./admin-media.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class AdminMediaComponent implements OnInit, OnDestroy {
  mediaTypes: string[] = ['Videos', 'Photos', 'Photo Album', 'Audio Track', 'Audio Album'];
  selectedMediaType: string;
  selectedFile: any;
  section: MediaSection = 'video';
  successMessages: string[] = [];
  errorMessages: string[] = [];
  driveFolderId = '';
  album: AudioAlbum = new AudioAlbum();
  searchTerm = '';
  itemCount = 0;
  private successSub: Subscription;

  constructor(
    private jsonService: JsonService,
    private route: ActivatedRoute,
    private dialog: MatDialog,
  ) { }

  // LIFECYCLE HOOKS

  ngOnInit(): void {
    const dataSection = this.route.snapshot.data?.['mediaSection'];
    this.section = this.isSection(dataSection) ? dataSection : 'video';

    // The source is a BehaviorSubject; skip its retained value so re-entering
    // the page does not replay a banner from an earlier visit.
    this.successSub = this.jsonService.successMessagesObservable.pipe(skip(1)).subscribe(
      (messages: string[]) => {
        this.successMessages = messages;
      }
    );
  }

  ngOnDestroy(): void {
    this.successSub?.unsubscribe();
  }

  // PUBLIC METHODS

  get pageTitle(): string {
    return this.section === 'photo-albums' ? 'Photos' : this.section === 'audio' ? 'Audio' : 'Video';
  }

  get metaLabel(): string {
    return `${this.itemCount} ${this.itemCount === 1 ? 'item' : 'items'}`;
  }

  get mediaTypeIds(): string[] {
    return this.section === 'audio'
      ? [MediaConstants.AUDIO_ALBUM.id]
      : [MediaConstants.VIDEO.id];
  }

  openCreate(): void {
    this.openDialog(this.section as 'video' | 'audio', null);
  }

  openEdit(media: UploadableMedia): void {
    this.openDialog(this.section as 'video' | 'audio', media);
  }

  onSearchChange(query: string): void {
    this.searchTerm = query;
  }

  private openDialog(section: 'video' | 'audio', media: UploadableMedia | null): void {
    this.dialog.open(AdminMediaFormDialogComponent, {
      data: { section, media },
      width: '760px',
      maxWidth: '96vw',
      panelClass: 'admin-media-dialog',
      autoFocus: 'first-tabbable',
      // The default post-animation trap fires late enough to steal focus from a field already being typed in.
      delayFocusTrap: false,
    });
  }

  private isSection(value: unknown): value is MediaSection {
    return value === 'video' || value === 'audio' || value === 'photo-albums';
  }

  dismissSuccess(message: string): void {
    this.successMessages = (this.successMessages || []).filter(m => m !== message);
  }

  dismissError(message: string): void {
    this.errorMessages = (this.errorMessages || []).filter(m => m !== message);
  }

  inputFileChangeEvent(files: any): void {
    this.clearMessages();
    this.selectedFile = files[0];
    const fileReader = new FileReader();
    fileReader.readAsText(this.selectedFile, 'UTF-8');
    fileReader.onload = () => {
      const jsonString = fileReader.result as string;
      this.parseJson(jsonString);
    };
    fileReader.onerror = (error) => {
      console.error(error);
    };
  }

  private clearMessages(): void {
    this.errorMessages = [];
    this.successMessages = [];
  }

  private parseJson(jsonString: string): void {
    const validationResponse = this.jsonService.isValidJson(jsonString);
    if (validationResponse.isValid) {
      const json = JSON.parse(jsonString);
      this.bulkUploadMedia(json);
    } else {
      validationResponse.message = 'ERROR: Uploaded file is not valid JSON.';
      this.printJsonErrors(validationResponse);
    }
  }

  private bulkUploadMedia(mediaArray: any) {
    if (!Array.isArray(mediaArray)) {
      const validationResponse = new JsonValidationResponse();
      validationResponse.message = 'ERROR: Uploaded JSON file is not an array.';
      this.printJsonErrors(validationResponse);
    }
    this.jsonService.bulkUploadMediaFromJson(mediaArray);
  }

  private printJsonErrors(validationResponse: JsonValidationResponse): void {
    if (!validationResponse) {
      return;
    }

    if (validationResponse.message) {
      this.errorMessages.push(validationResponse.message);
    }

    if (validationResponse.error && validationResponse.error.message) {
      this.errorMessages.push(validationResponse.error.message);
    }

    if (validationResponse.error && validationResponse.error.stack) {
      this.errorMessages.push(validationResponse.error.stack);
    }
  }
}
