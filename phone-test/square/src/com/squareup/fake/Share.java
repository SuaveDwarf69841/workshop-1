package com.squareup.fake;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;

/** Shares a small receipt picture to Workshop the way Android's share sheet does. */
public class Share extends Activity {
    @Override protected void onCreate(Bundle s) {
        super.onCreate(s);
        Intent i = new Intent(Intent.ACTION_SEND);
        i.setType("image/png");
        i.setPackage("au.workshop.app");
        i.putExtra(Intent.EXTRA_STREAM, Uri.parse("content://com.squareup.fake.files/receipt.png"));
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_DOCUMENT | Intent.FLAG_ACTIVITY_MULTIPLE_TASK);
        startActivity(i);
        finish();
    }
}
